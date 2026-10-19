import { TextMessage } from "../types/message";
import type { RoomPreview } from "../types/room";
import { apiClient } from "./client";

export const roomsApi = {
  async createDirect(userId: string) {
    return apiClient.post<{ room: RoomPreview }>("/rooms/direct", { userId });
  },

  async list() {
    return apiClient.get<{ rooms: RoomPreview[] }>("/rooms");
  },

  async getRoomMessages(roomId: string) {
    return apiClient.get<{
      messages: TextMessage[];
      limit: number;
      offset: number;
    }>(`/rooms/${roomId}/messages`);
  },
};
