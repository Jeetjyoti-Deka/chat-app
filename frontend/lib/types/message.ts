// Wire types for the WebSocket and history endpoint.
// Mirror of backend/internal/realtime/messages.go. The backend is the source
// of truth: change it there first, then here.

// A stored message. Same shape on the socket (`message` frame) and in
// GET /rooms/{id}/messages. `seq` is per room, gap-free, assigned by the server.
export type ChatMessage = {
  roomId: string;
  seq: number;
  senderId: string;
  clientMsgId: string;
  text: string;
  createdAt: string; // ISO timestamp, set by the server
};

// Client -> server. The server takes the sender from the session and sets the
// time itself; the client only says what and where.
export type SendFrame = {
  type: "send";
  payload: {
    roomId: string;
    clientMsgId: string; // idempotency key: resending it never creates a duplicate
    text: string;
  };
};

// Client -> server: "I am typing in this room". Fire-and-forget: no ack, never
// stored, never resent after a reconnect. There is no "stopped typing" frame:
// the client throttles how often it sends, and receivers expire the indicator.
export type TypingFrame = {
  type: "typing";
  payload: { roomId: string };
};

export type ClientFrame = SendFrame | TypingFrame;

// Server -> client, to the other members' connections (not the typer's own
// tabs). senderId comes from the session, like a message's.
export type TypingPayload = {
  roomId: string;
  senderId: string;
};

export type AckPayload = {
  clientMsgId: string;
  roomId: string;
  seq: number;
  createdAt: string;
};

export type ErrorCode = "invalid_payload" | "not_member" | "internal";

export type ErrorPayload = {
  code: ErrorCode;
  message: string;
  clientMsgId?: string;
};

// Server -> client.
export type ServerFrame =
  | { type: "message"; payload: ChatMessage } // to every member connection except the sending tab
  | { type: "ack"; payload: AckPayload } // to the sending tab, after the transaction commits
  | { type: "error"; payload: ErrorPayload }
  | { type: "typing"; payload: TypingPayload }; // ephemeral, see TypingFrame

// A message the user sent that has no seq yet. Lives only in the client.
export type PendingMessage = {
  roomId: string;
  clientMsgId: string;
  text: string;
  createdAt: string; // local time, for display only
  status: "sending" | "failed";
  error?: string;
};

// GET /rooms/{id}/messages. Messages are oldest first in both directions.
export type MessagesPage = {
  messages: ChatMessage[];
  hasMore: boolean;
};
