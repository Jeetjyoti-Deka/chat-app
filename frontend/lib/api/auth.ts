import { apiClient } from "./client";

export const authApi = {
  // 204 + Set-Cookie session_id on success, 401 on bad credentials.
  login(email: string, password: string) {
    return apiClient.post<void>("/login", { email, password });
  },

  // 204 on success. Does not log in.
  signup(email: string, username: string, password: string) {
    return apiClient.post<void>("/signup", { email, username, password });
  },

  logout() {
    return apiClient.delete<void>("/logout");
  },
};
