"use client";

import { usersApi } from "@/lib/api/users";
import type { User } from "@/lib/types/user";
import { createContext, useContext, useEffect, useState } from "react";

type UserContextType = {
  currentUser: User | null;
  userLoading: boolean;
};

const UserContext = createContext<UserContextType | null>(null);

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userLoading, setUserLoading] = useState(true);

  useEffect(() => {
    usersApi
      .getMe()
      .then(setCurrentUser)
      .catch((e) => console.error(e)) // a 401 already redirected to login
      .finally(() => setUserLoading(false));
  }, []);

  return (
    <UserContext.Provider value={{ currentUser, userLoading }}>
      {children}
    </UserContext.Provider>
  );
}

export const useUser = () => {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error("useUser must be used inside UserProvider");
  return ctx;
};
