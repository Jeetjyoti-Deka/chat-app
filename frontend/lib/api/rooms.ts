import type { MessagesPage } from "../types/message";
import type { RoomRow } from "../types/room";
import { apiClient } from "./client";

export type HistoryQuery =
  | { latest: true } // newest page (opening a room)
  | { before: number } // older than seq N (scrolling up)
  | { after: number }; // newer than seq N (catch-up after reconnect; N may be 0)

export const roomsApi = {
  list() {
    return apiClient.get<{ rooms: RoomRow[] }>("/rooms");
  },

  // Idempotent: returns the existing room if the pair already has one.
  createDirect(otherUserId: string) {
    return apiClient.post<{ roomId: string }>(`/room/${otherUserId}`);
  },

  messages(roomId: string, q: HistoryQuery, limit?: number) {
    const params = new URLSearchParams();
    if ("before" in q) params.set("before", String(q.before));
    if ("after" in q) params.set("after", String(q.after));
    if (limit) params.set("limit", String(limit));
    const qs = params.toString();
    return apiClient.get<MessagesPage>(
      `/rooms/${roomId}/messages${qs ? `?${qs}` : ""}`,
    );
  },

  // Advances my last_read_seq to `seq` (never moves it backwards).
  markRead(roomId: string, seq: number) {
    return apiClient.post<void>(`/rooms/${roomId}/read?seq=${seq}`);
  },
};
