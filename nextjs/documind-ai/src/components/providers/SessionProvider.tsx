"use client";

import { createContext, ReactNode, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { apiRequest, SESSION_KEY } from "@/lib/api";
import type { SessionUser } from "@/lib/types";

interface SessionContextType {
  user: SessionUser | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<SessionUser>;
  logout: () => void;
}

const SessionContext = createContext<SessionContextType | null>(null);
const CHANGE_EVENT = "afi:session";
const SERVER = "__server__";

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be inside SessionProvider");
  return context;
}

// The session lives in localStorage; read it as an external store.
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(CHANGE_EVENT, callback);
  window.addEventListener("afi:logout", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CHANGE_EVENT, callback);
    window.removeEventListener("afi:logout", callback);
  };
}

export default function SessionProvider({ children }: { children: ReactNode }) {
  const raw = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(SESSION_KEY),
    () => SERVER,
  );

  const user = useMemo<SessionUser | null>(() => {
    if (!raw || raw === SERVER) return null;
    try {
      return JSON.parse(raw)?.user ?? null;
    } catch {
      return null;
    }
  }, [raw]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiRequest<{ token: string; user: SessionUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem(SESSION_KEY, JSON.stringify(data));
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return data.user;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return (
    <SessionContext.Provider value={{ user, ready: raw !== SERVER, login, logout }}>
      {children}
    </SessionContext.Provider>
  );
}
