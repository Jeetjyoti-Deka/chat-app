// One WebSocket per browser tab, shared by every room. The server's hub is
// keyed by user, so it pushes messages for all of the user's rooms down this
// one connection; the client routes them by roomId.
//
// Close handling follows docs/phase-1-design.md §3.1: every close means
// "reconnect", unless the code says don't (1000, 4401). Correctness never
// depends on the code arriving: a kicked slow client often sees 1006 instead
// of 4001, and still reconnects and catches up.

import { usersApi } from "./api/users";
import { API_URL, ApiError } from "./api/client";
import type { ClientFrame, ServerFrame } from "./types/message";

export const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ||
  API_URL.replace(/^http/, "ws").replace(/\/$/, "") + "/ws"; // http->ws, https->wss

export type SocketStatus = "connecting" | "open" | "reconnecting" | "closed";

// 1000: normal close (logout, navigated away). 4401: session invalid.
const NO_RECONNECT = new Set([1000, 4401]);

const BACKOFF_BASE_MS = 500;
const BACKOFF_CAP_MS = 30_000;

type Handlers = {
  onFrame: (frame: ServerFrame) => void;
  // Fires on every successful open. `isReconnect` is true from the second
  // open on: that's when the caller must catch up with ?after=lastSeq.
  onOpen: (isReconnect: boolean) => void;
  onStatus: (status: SocketStatus) => void;
};

export class ChatSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private everOpened = false;
  private stopped = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private handlers: Handlers) {}

  start() {
    this.stopped = false;
    window.addEventListener("online", this.onBrowserOnline);
    this.connect();
  }

  // Close for good (logout, leaving the chat pages). Sends 1000, so nothing
  // on either side treats it as an error.
  stop() {
    this.stopped = true;
    window.removeEventListener("online", this.onBrowserOnline);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.ws?.close(1000, "client closed");
    this.ws = null;
    this.handlers.onStatus("closed");
  }

  // Returns false if the socket isn't open. For a `send`, the caller keeps the
  // message as pending and resends it after the next open (same clientMsgId,
  // so the server never stores it twice). A `typing` frame is just dropped.
  send(frame: ClientFrame): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(frame));
    return true;
  }

  private connect() {
    if (this.stopped) return;
    this.handlers.onStatus(this.everOpened ? "reconnecting" : "connecting");

    // The browser sends the session cookie on the handshake by itself.
    const ws = new WebSocket(WS_URL);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      const isReconnect = this.everOpened;
      this.everOpened = true;
      this.attempt = 0;
      this.handlers.onStatus("open");
      this.handlers.onOpen(isReconnect);
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      let frame: ServerFrame;
      try {
        frame = JSON.parse(event.data);
      } catch {
        console.error("ws: invalid frame", event.data);
        return;
      }
      this.handlers.onFrame(frame);
    };

    // onerror always comes with an onclose; all handling is there.
    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stopped) return;

      if (NO_RECONNECT.has(event.code)) {
        console.info("ws: closed, not reconnecting", event.code, event.reason);
        this.handlers.onStatus("closed");
        if (event.code === 4401) window.dispatchEvent(new Event("unauthorized"));
        return;
      }

      console.info("ws: closed, will reconnect", event.code, event.reason);
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    this.handlers.onStatus("reconnecting");
    // 0.5 s, 1 s, 2 s, ... capped at 30 s, each scaled by a random 0.5x-1.5x
    // so clients dropped together (a deploy, a kick wave) don't return together.
    const exp = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** this.attempt);
    const delay = exp * (0.5 + Math.random());
    this.attempt++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.reconnect();
    }, delay);
  }

  private async reconnect() {
    if (this.stopped) return;
    // A failed handshake looks the same to JS whether the network is down or
    // the session expired (the server answers 401 before upgrading, and the
    // browser only reports 1006). Ask a plain endpoint first: a 401 there
    // means stop and go to login (the API client fires "unauthorized").
    try {
      await usersApi.getMe();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        this.stop();
        return;
      }
      // Network still down (or server restarting): back off and try again.
      if (!this.stopped) this.scheduleReconnect();
      return;
    }
    this.connect();
  }

  // The OS says the network is back: skip the rest of the backoff.
  private onBrowserOnline = () => {
    if (this.stopped || this.ws || !this.retryTimer) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    void this.reconnect();
  };
}
