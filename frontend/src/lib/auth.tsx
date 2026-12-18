"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import useSWR from "swr";
import { api } from "./api";
import type { Role, User } from "./types";

type AuthState = {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<unknown>;
  logout: () => Promise<void>;
  can: (min: Role) => boolean;
};

const rank: Record<Role, number> = { STAFF: 1, MANAGER: 2, ADMIN: 3 };
const AuthCtx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, error, isLoading, mutate } = useSWR<{ user: User }>("/auth/me", {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  });
  const user = error ? null : (data?.user ?? null);

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    // Full page load so no cached data from this session survives.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  }, []);

  const can = useCallback((min: Role) => !!user && rank[user.role] >= rank[min], [user]);

  return (
    <AuthCtx.Provider value={{ user, loading: isLoading, refresh: () => mutate(), logout, can }}>{children}</AuthCtx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
