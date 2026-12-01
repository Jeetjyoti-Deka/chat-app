import type { User, UserSummary } from "../types/user";
import { apiClient } from "./client";

export const usersApi = {
  getMe() {
    return apiClient.get<User>("/users/me");
  },

  search(query: string) {
    return apiClient.get<{ users: UserSummary[] }>(
      `/users/search?q=${encodeURIComponent(query)}`,
    );
  },
};
