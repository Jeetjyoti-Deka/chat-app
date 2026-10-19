export type User = {
  id: string; // UUID
  username: string; // public identifier
  email?: string; // optional on frontend
  isOnline: boolean;
  lastSeen?: string;
};
