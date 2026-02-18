import { apiClient } from "./client";

type LoginResponse = {
  token: string;
};

export const authApi = {
  async login(email: string, password: string) {
    return apiClient.post<LoginResponse>("/login", {
      email,
      password,
    });
  },

  async signup(email: string, username: string, password: string) {
    return apiClient.post<void>("/signup", {
      email,
      username,
      password,
    });
  },
};
