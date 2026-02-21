import { usersApi } from "@/lib/api/users";
import { User } from "@/lib/types/user";
import { createContext, useContext, useEffect, useState } from "react";

type UserContextType = {
  currentUser: User | null;
};

const UserContext = createContext<UserContextType | null>(null);

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  useEffect(() => {
    async function getCurrentUser() {
      try {
        const res = await usersApi.getMe();
        setCurrentUser(res);
      } catch (e) {
        console.error(e);
      }
    }

    getCurrentUser();
  }, []);

  return (
    <UserContext.Provider value={{ currentUser }}>
      {children}
    </UserContext.Provider>
  );
}

export const useUser = () => {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error("useUser must be used inside UserProvider");
  return ctx;
};
