import type { User } from "../types/user";
import { apiClient } from "./client";

export const usersApi = {
  async search(query: string) {
    return apiClient.get<User[]>(
      `/users/search?q=${encodeURIComponent(query)}`,
    );
  },
};
