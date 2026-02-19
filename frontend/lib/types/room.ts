import type { Message } from "./message";
import type { User } from "./user";

export type Room = {
  id: string; // UUID
  created_at: string; // ISO timestamp
};

export type RoomPreview = {
  roomId: string;

  otherUser: User;

  lastMessage: Message | null;

  unreadCount: number;
};
