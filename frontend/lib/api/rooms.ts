import type { RoomPreview } from "../types/room";
import { apiClient } from "./client";

export const roomsApi = {
  async createDirect(userId: string) {
    return apiClient.post<{ room_id: string }>("/rooms/direct", { userId });
  },

  async list() {
    return apiClient.get<{ rooms: RoomPreview[] }>("/rooms");
  },
};
