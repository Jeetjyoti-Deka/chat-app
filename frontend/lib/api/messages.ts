import { Message } from "../types/message";
import { apiClient } from "./client";

export const messagesApi = {
  async getByRoom(roomId: string) {
    return apiClient.get<Message[]>(`/rooms/${roomId}/messages`);
  },
};
