import type { Message } from "./message";
import type { User } from "./user";

export type Room = {
  id: string; // UUID
  created_at: string; // ISO timestamp
};

export type RoomPreview = {
  room_id: string;

  other_user: User;

  last_message: Message | null;

  unread_count: number;
};
