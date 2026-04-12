import { apiClient } from "./client";

type AuthResponse = {
  message: string;
};

export const authApi = {
  async login(email: string, password: string) {
    return apiClient.post<AuthResponse>("/login", {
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

  async logout() {
    return apiClient.post<AuthResponse>("/logout");
  },
};
