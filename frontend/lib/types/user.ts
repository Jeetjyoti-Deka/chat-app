// GET /users/me
export type User = {
  id: string; // UUID
  username: string;
  email: string;
};

// GET /users/search?q= (no email: other users' emails are private)
export type UserSummary = {
  id: string;
  username: string;
};
