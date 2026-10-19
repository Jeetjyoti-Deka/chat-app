import type { Message, TextMessage } from "./message";
import type { User } from "./user";

export type Room = {
  id: string; // UUID
  created_at: string; // ISO timestamp
};

export type RoomPreview = {
  roomId: string;

  otherUser: User;

  lastMessage: TextMessage | null;

  unreadCount: number;
};
