"use client";

// Client side of the delivery guarantees (docs/phase-1-design.md §3.1, §4).
//
// - One socket for the whole session; frames are routed by roomId.
// - Messages are identified by (roomId, seq) and merged with mergeBySeq, so
//   duplicates are harmless.
// - After EVERY open (first or reconnect): resend pending sends, refresh the
//   room list, and catch up each loaded room with ?after=<contiguous end>.
//   The socket is always open before the fetch, so anything committed in
//   between arrives on at least one path. Duplicates are fine; gaps are not.
// - A live message that would leave a hole triggers the same catch-up.
// - All fetches for one room run one after another (runForRoom), so a
//   catch-up never races the initial page load or "load older".

import { roomsApi } from "@/lib/api/rooms";
import { contiguousEnd, hasGap, MAX_TEXT_BYTES, mergeBySeq, textBytes } from "@/lib/merge";
import { ChatSocket, type SocketStatus } from "@/lib/socket";
import type {
  ChatMessage,
  PendingMessage,
  ServerFrame,
} from "@/lib/types/message";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRooms } from "./room-context";
import { useUser } from "./user-context";

const PAGE_SIZE = 50;
const CATCH_UP_PAGE_SIZE = 100; // backend max

// Typing indicators. The server only relays "X is typing in room R"; there is
// no "stopped" frame. So the sender repeats the frame at most every
// TYPING_SEND_INTERVAL_MS while keys are being pressed, and a receiver hides
// the indicator TYPING_EXPIRE_MS after the last frame. The expiry must be
// longer than the interval (plus network jitter), or the indicator flickers
// while someone types steadily.
const TYPING_SEND_INTERVAL_MS = 3_000; // phase-0-design §6
const TYPING_EXPIRE_MS = 5_000; // phase-0-design §7

export type RoomMessages = {
  messages: ChatMessage[]; // ascending by seq
  hasOlder: boolean;
  status: "loading" | "ready" | "error";
  loadingOlder: boolean;
};

type ChatContextType = {
  status: SocketStatus;
  roomState: (roomId: string) => RoomMessages | undefined;
  pendingFor: (roomId: string) => PendingMessage[];
  openRoom: (roomId: string) => void;
  loadOlder: (roomId: string) => void;
  sendMessage: (roomId: string, text: string) => string | null; // error text, or null
  retry: (clientMsgId: string) => void;
  discard: (clientMsgId: string) => void;
  notifyTyping: (roomId: string) => void; // call on every keystroke; throttled inside
  typingIn: (roomId: string) => string[]; // user ids currently typing in the room
  showUserSearch: boolean;
  toggleUserSearch: (val: boolean) => void;
};

const ChatContext = createContext<ChatContextType | null>(null);

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { applyMessage, refreshRooms } = useRooms();
  const { currentUser } = useUser();
  const meRef = useRef<string | undefined>(undefined);
  meRef.current = currentUser?.id;

  const [status, setStatus] = useState<SocketStatus>("connecting");
  const [showUserSearch, setShowUserSearch] = useState(false);

  // State is mirrored in refs so the long-lived socket handlers and async
  // fetches always read the latest value, not a stale closure.
  const [byRoom, setByRoomState] = useState<Record<string, RoomMessages>>({});
  const byRoomRef = useRef<Record<string, RoomMessages>>({});
  const [pending, setPendingState] = useState<Record<string, PendingMessage>>({});
  const pendingRef = useRef<Record<string, PendingMessage>>({});
  const socketRef = useRef<ChatSocket | null>(null);
  const queues = useRef(new Map<string, Promise<void>>());

  // roomId -> ids of users typing there. Never persisted anywhere.
  const [typing, setTyping] = useState<Record<string, string[]>>({});
  const typingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const lastTypingSent = useRef(new Map<string, number>()); // roomId -> ms

  const stopTyping = useCallback((roomId: string, senderId: string) => {
    const key = `${roomId}:${senderId}`;
    const timer = typingTimers.current.get(key);
    if (timer === undefined) return; // not shown: skip the re-render
    clearTimeout(timer);
    typingTimers.current.delete(key);
    setTyping((prev) => {
      const rest = (prev[roomId] ?? []).filter((id) => id !== senderId);
      const next = { ...prev };
      if (rest.length) next[roomId] = rest;
      else delete next[roomId];
      return next;
    });
  }, []);

  const startTyping = useCallback(
    (roomId: string, senderId: string) => {
      const key = `${roomId}:${senderId}`;
      const existing = typingTimers.current.get(key);
      if (existing !== undefined) clearTimeout(existing);
      else
        setTyping((prev) => ({ ...prev, [roomId]: [...(prev[roomId] ?? []), senderId] }));
      typingTimers.current.set(
        key,
        setTimeout(() => stopTyping(roomId, senderId), TYPING_EXPIRE_MS),
      );
    },
    [stopTyping],
  );

  useEffect(() => {
    const timers = typingTimers.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  const setRoom = useCallback(
    (roomId: string, fn: (r: RoomMessages | undefined) => RoomMessages) => {
      const next = { ...byRoomRef.current, [roomId]: fn(byRoomRef.current[roomId]) };
      byRoomRef.current = next;
      setByRoomState(next);
    },
    [],
  );

  const setPending = useCallback((next: Record<string, PendingMessage>) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  // Merge messages into a room we are tracking, and drop any pending send
  // they confirm (catch-up can deliver my own message before its ack).
  const mergeInto = useCallback(
    (roomId: string, incoming: ChatMessage[]) => {
      if (incoming.length === 0) return;
      if (byRoomRef.current[roomId]) {
        setRoom(roomId, (r) => ({ ...r!, messages: mergeBySeq(r!.messages, incoming) }));
      }
      const confirmed = incoming.filter((m) => pendingRef.current[m.clientMsgId]);
      if (confirmed.length > 0) {
        const next = { ...pendingRef.current };
        for (const m of confirmed) delete next[m.clientMsgId];
        setPending(next);
      }
    },
    [setRoom, setPending],
  );

  // Serialize async work per room.
  const runForRoom = useCallback((roomId: string, task: () => Promise<void>) => {
    const prev = queues.current.get(roomId) ?? Promise.resolve();
    const next = prev.then(task).catch((e) => console.error(e));
    queues.current.set(roomId, next);
    return next;
  }, []);

  const loadLatest = useCallback(
    async (roomId: string) => {
      setRoom(roomId, (r) => r ?? { messages: [], hasOlder: false, status: "loading", loadingOlder: false });
      try {
        const page = await roomsApi.messages(roomId, { latest: true }, PAGE_SIZE);
        mergeInto(roomId, page.messages);
        setRoom(roomId, (r) => ({ ...r!, hasOlder: page.hasMore, status: "ready" }));
      } catch (e) {
        setRoom(roomId, (r) => ({ ...r!, status: "error" }));
        throw e;
      }
    },
    [setRoom, mergeInto],
  );

  const catchUp = useCallback(
    (roomId: string) =>
      runForRoom(roomId, async () => {
        const state = byRoomRef.current[roomId];
        if (!state) return;
        let after = contiguousEnd(state.messages);
        if (after === null) {
          await loadLatest(roomId);
          return;
        }
        for (;;) {
          const page = await roomsApi.messages(roomId, { after }, CATCH_UP_PAGE_SIZE);
          mergeInto(roomId, page.messages);
          if (!page.hasMore || page.messages.length === 0) break;
          after = page.messages[page.messages.length - 1].seq;
        }
        setRoom(roomId, (r) => ({ ...r!, status: "ready" }));
      }),
    [runForRoom, loadLatest, mergeInto, setRoom],
  );

  const sendFrame = useCallback((p: PendingMessage) => {
    return (
      socketRef.current?.send({
        type: "send",
        payload: { roomId: p.roomId, clientMsgId: p.clientMsgId, text: p.text },
      }) ?? false
    );
  }, []);

  const onFrame = useCallback(
    (frame: ServerFrame) => {
      switch (frame.type) {
        case "message": {
          const msg = frame.payload;
          applyMessage(msg);
          // The message they were typing has arrived: hide the indicator now
          // rather than letting it linger until it expires.
          stopTyping(msg.roomId, msg.senderId);
          const state = byRoomRef.current[msg.roomId];
          if (!state) return; // room not open: the sidebar preview is enough
          mergeInto(msg.roomId, [msg]);
          if (state.status === "ready" && hasGap(byRoomRef.current[msg.roomId].messages)) {
            void catchUp(msg.roomId);
          }
          return;
        }
        case "ack": {
          const ack = frame.payload;
          const p = pendingRef.current[ack.clientMsgId];
          if (!p || !meRef.current) {
            // Ack for a send this tab no longer holds: fetch to be safe.
            void catchUp(ack.roomId);
            return;
          }
          const msg: ChatMessage = {
            roomId: ack.roomId,
            seq: ack.seq,
            senderId: meRef.current,
            clientMsgId: ack.clientMsgId,
            text: p.text,
            createdAt: ack.createdAt,
          };
          applyMessage(msg);
          mergeInto(ack.roomId, [msg]); // also clears the pending entry
          return;
        }
        case "error": {
          const err = frame.payload;
          const p = err.clientMsgId && pendingRef.current[err.clientMsgId];
          if (!p) {
            console.warn("ws error frame", err);
            return;
          }
          setPending({
            ...pendingRef.current,
            [p.clientMsgId]: { ...p, status: "failed", error: err.message },
          });
          return;
        }
        case "typing": {
          const { roomId, senderId } = frame.payload;
          // The server already skips the typer's own tabs; this is a guard.
          if (senderId === meRef.current) return;
          startTyping(roomId, senderId);
          return;
        }
      }
    },
    [applyMessage, mergeInto, catchUp, setPending, stopTyping, startTyping],
  );

  const onOpen = useCallback(() => {
    // Same clientMsgId as before: if the first attempt was saved and only the
    // ack was lost, the server returns the original seq instead of a duplicate.
    for (const p of Object.values(pendingRef.current)) {
      if (p.status === "sending") sendFrame(p);
    }
    void refreshRooms();
    for (const roomId of Object.keys(byRoomRef.current)) void catchUp(roomId);
  }, [sendFrame, refreshRooms, catchUp]);

  // Handlers change identity on re-render; the socket calls through this ref.
  const handlersRef = useRef({ onFrame, onOpen });
  handlersRef.current = { onFrame, onOpen };

  useEffect(() => {
    const socket = new ChatSocket({
      onFrame: (f) => handlersRef.current.onFrame(f),
      onOpen: () => handlersRef.current.onOpen(),
      onStatus: setStatus,
    });
    socketRef.current = socket;
    socket.start();
    return () => {
      socket.stop();
      socketRef.current = null;
    };
  }, []);

  const openRoom = useCallback(
    (roomId: string) => {
      const state = byRoomRef.current[roomId];
      if (state && state.status !== "error") return; // kept current by the socket
      void runForRoom(roomId, async () => {
        await loadLatest(roomId);
        // A live frame merged during the load can sit past the page's end.
        if (hasGap(byRoomRef.current[roomId].messages)) void catchUp(roomId);
      });
    },
    [runForRoom, loadLatest, catchUp],
  );

  const loadOlder = useCallback(
    (roomId: string) => {
      const state = byRoomRef.current[roomId];
      if (!state || !state.hasOlder || state.loadingOlder || state.messages.length === 0) return;
      setRoom(roomId, (r) => ({ ...r!, loadingOlder: true }));
      void runForRoom(roomId, async () => {
        try {
          const first = byRoomRef.current[roomId].messages[0].seq;
          const page = await roomsApi.messages(roomId, { before: first }, PAGE_SIZE);
          mergeInto(roomId, page.messages);
          setRoom(roomId, (r) => ({ ...r!, hasOlder: page.hasMore }));
        } finally {
          setRoom(roomId, (r) => ({ ...r!, loadingOlder: false }));
        }
      });
    },
    [runForRoom, mergeInto, setRoom],
  );

  const sendMessage = useCallback(
    (roomId: string, raw: string): string | null => {
      const text = raw.trim();
      if (!text) return null;
      if (textBytes(text) > MAX_TEXT_BYTES) return "Message is too long.";
      const p: PendingMessage = {
        roomId,
        clientMsgId: crypto.randomUUID(),
        text,
        createdAt: new Date().toISOString(),
        status: "sending",
      };
      setPending({ ...pendingRef.current, [p.clientMsgId]: p });
      sendFrame(p); // if the socket is down, onOpen resends it
      // Receivers hide the indicator when this message lands, so the next
      // keystroke must announce typing again right away, not after the throttle.
      lastTypingSent.current.delete(roomId);
      return null;
    },
    [sendFrame, setPending],
  );

  const retry = useCallback(
    (clientMsgId: string) => {
      const p = pendingRef.current[clientMsgId];
      if (!p) return;
      const again: PendingMessage = { ...p, status: "sending", error: undefined };
      setPending({ ...pendingRef.current, [clientMsgId]: again });
      sendFrame(again);
    },
    [sendFrame, setPending],
  );

  const discard = useCallback(
    (clientMsgId: string) => {
      const next = { ...pendingRef.current };
      delete next[clientMsgId];
      setPending(next);
    },
    [setPending],
  );

  // Throttled: at most one frame per room per TYPING_SEND_INTERVAL_MS. If the
  // socket is down the frame is dropped, not queued; a stale "typing" is
  // worse than none.
  const notifyTyping = useCallback((roomId: string) => {
    const now = Date.now();
    const last = lastTypingSent.current.get(roomId) ?? 0;
    if (now - last < TYPING_SEND_INTERVAL_MS) return;
    const sent = socketRef.current?.send({ type: "typing", payload: { roomId } }) ?? false;
    if (sent) lastTypingSent.current.set(roomId, now);
  }, []);

  const typingIn = useCallback((roomId: string) => typing[roomId] ?? [], [typing]);

  const roomState = useCallback((roomId: string) => byRoom[roomId], [byRoom]);

  const pendingFor = useCallback(
    (roomId: string) =>
      Object.values(pending)
        .filter((p) => p.roomId === roomId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [pending],
  );

  return (
    <ChatContext.Provider
      value={{
        status,
        roomState,
        pendingFor,
        openRoom,
        loadOlder,
        sendMessage,
        retry,
        discard,
        notifyTyping,
        typingIn,
        showUserSearch,
        toggleUserSearch: setShowUserSearch,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export const useChat = () => {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used inside ChatProvider");
  return ctx;
};
