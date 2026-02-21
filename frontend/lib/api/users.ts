import type { User } from "../types/user";
import { apiClient } from "./client";

export const usersApi = {
  async search(query: string) {
    return apiClient.get<{ users: User[] }>(
      `/users/search?q=${encodeURIComponent(query)}`,
    );
  },

  async getMe() {
    return apiClient.get<User>("/users/me");
  },
};
