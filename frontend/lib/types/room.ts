import type { UserSummary } from "./user";

// One row of GET /rooms, exactly as the backend sends it (snake_case).
export type RoomRow = {
  id: string;
  last_seq: number;
  created_at: string;
  me_last_read: number;
  other_last_read: number;
  last_message_seq: number | null;
  sender_id: string | null; // null when the room has no messages yet
  body: string | null;
  last_msg_created_at: string | null;
  client_msg_id: string | null;
  unread_count: number;
  other_user_id: string;
  username: string;
};

export type LastMessage = {
  seq: number;
  senderId: string;
  text: string;
  createdAt: string;
};

// What the UI works with.
export type RoomPreview = {
  roomId: string;
  otherUser: UserSummary;
  lastMessage: LastMessage | null;
  lastSeq: number;
  myLastRead: number;
  otherLastRead: number;
  createdAt: string;
};

export function roomFromRow(row: RoomRow): RoomPreview {
  // sender_id is the only field that is reliably null for an empty room
  // (the backend fills body/seq/created_at with zero values in that case).
  const lastMessage: LastMessage | null =
    row.sender_id && row.last_msg_created_at
      ? {
          seq: row.last_seq,
          senderId: row.sender_id,
          text: row.body ?? "",
          createdAt: row.last_msg_created_at,
        }
      : null;

  return {
    roomId: row.id,
    otherUser: { id: row.other_user_id, username: row.username },
    lastMessage,
    lastSeq: row.last_seq,
    myLastRead: row.me_last_read,
    otherLastRead: row.other_last_read,
    createdAt: row.created_at,
  };
}

// Same definition as the backend: last_seq - my last_read_seq. Sending a
// message also advances the sender's last_read_seq, so own messages never count.
export function unreadCount(room: RoomPreview): number {
  return Math.max(0, room.lastSeq - room.myLastRead);
}
