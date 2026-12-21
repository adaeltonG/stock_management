"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import useSWR, { SWRConfig } from "swr";
import { useAuth } from "./auth";
import type { Building } from "./types";

/*
 * The building picked in the switcher. Each browser tab keeps its own choice
 * (sessionStorage), and new tabs start from the last one used (localStorage).
 * api() sends it as the X-Building header on every request.
 */
const KEY = "stock_building";

export function storedBuildingId(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
}

function storeBuildingId(id: string) {
  sessionStorage.setItem(KEY, id);
  localStorage.setItem(KEY, id);
}

/** Dot colour per building, in switcher order. */
export const BUILDING_COLORS = ["#2f7a45", "#257de0", "#f47230", "#6a4ce2"];

type BuildingState = {
  building: Building;
  buildings: Building[];
  /** True when the user is tied to one building and cannot switch. */
  locked: boolean;
  colorOf: (id: string) => string;
  setBuilding: (id: string) => void;
};

const Ctx = createContext<BuildingState | null>(null);

export function BuildingProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const { user } = useAuth();
  const { data } = useSWR<{ buildings: Building[] }>("/buildings");
  const [picked, setPicked] = useState<string | null>(storedBuildingId);

  const setBuilding = useCallback((id: string) => {
    storeBuildingId(id);
    setPicked(id);
  }, []);
  const colorOf = useCallback(
    (id: string) => BUILDING_COLORS[Math.max(0, (data?.buildings ?? []).findIndex((b) => b.id === id)) % BUILDING_COLORS.length],
    [data],
  );

  const buildings = data?.buildings ?? [];
  const building =
    buildings.find((b) => b.id === user?.buildingId) ?? buildings.find((b) => b.id === picked) ?? buildings[0] ?? null;
  if (!building) return <>{fallback}</>;

  // Keep the stored id in step with what is shown, before any child sends a request.
  if (typeof window !== "undefined" && sessionStorage.getItem(KEY) !== building.id) sessionStorage.setItem(KEY, building.id);

  return (
    <Ctx.Provider value={{ building, buildings, locked: Boolean(user?.buildingId), colorOf, setBuilding }}>
      {children}
    </Ctx.Provider>
  );
}

/**
 * Data cache for the current building only. Switching building swaps in a fresh cache and
 * remounts the page, so nothing from the other building can show (or be submitted) by mistake.
 */
export function BuildingScope({ children }: { children: ReactNode }) {
  const { building } = useBuilding();
  return (
    <SWRConfig key={building.id} value={{ provider: () => new Map() }}>
      {children}
    </SWRConfig>
  );
}

export function useBuilding() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useBuilding must be used inside BuildingProvider");
  return ctx;
}
