"use client";

import { createContext, useContext, useEffect } from "react";
import { useRouter } from "next/navigation";

const AuthContext = createContext(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  useEffect(() => {
    const handler = (event: Event) => {
      router.replace("/");
    };

    window.addEventListener("unauthorized", handler);
    return () => window.removeEventListener("unauthorized", handler);
  }, [router]);

  return <AuthContext.Provider value={null}>{children}</AuthContext.Provider>;
}
