"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { num } from "@/lib/format";
import type { Item, ItemPack } from "@/lib/types";

/** One row of the take-out list: an item taken as singles or as one of its packs. */
export type CartLine = { key: string; item: Item; pack: ItemPack | null; count: number };

export const lineKey = (itemId: string, pack: ItemPack | null) => `${itemId}:${pack?.id ?? "single"}`;
export const unitsOf = (l: Pick<CartLine, "pack" | "count">) => l.count * (l.pack ? num(l.pack.size) : 1);

type CartState = {
  lines: CartLine[];
  /** Set the count for an item + pack (0 removes the line). */
  setLine: (item: Item, pack: ItemPack | null, count: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** Single units of an item already in the list, optionally leaving one line out. */
  unitsFor: (itemId: string, exceptKey?: string) => number;
};

const Ctx = createContext<CartState | null>(null);

/** Kept above the pages so the list survives moving between tabs; reset when the building changes. */
export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);

  const setLine = useCallback((item: Item, pack: ItemPack | null, count: number) => {
    const key = lineKey(item.id, pack);
    setLines((ls) => {
      if (count <= 0) return ls.filter((l) => l.key !== key);
      if (ls.some((l) => l.key === key)) return ls.map((l) => (l.key === key ? { ...l, item, pack, count } : l));
      return [...ls, { key, item, pack, count }];
    });
  }, []);
  const remove = useCallback((key: string) => setLines((ls) => ls.filter((l) => l.key !== key)), []);
  const clear = useCallback(() => setLines([]), []);
  const unitsFor = useCallback(
    (itemId: string, exceptKey?: string) => lines.filter((l) => l.item.id === itemId && l.key !== exceptKey).reduce((s, l) => s + unitsOf(l), 0),
    [lines],
  );

  const value = useMemo(() => ({ lines, setLine, remove, clear, unitsFor }), [lines, setLine, remove, clear, unitsFor]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
