"use client";

import clsx from "clsx";
import { Lock } from "lucide-react";
import { useBuilding } from "@/lib/building";
import { useToast } from "./toast";

/** Segmented control to flip between buildings; a fixed label for users tied to one building. */
export function BuildingSwitcher({ compact, wide, onDark }: { compact?: boolean; wide?: boolean; onDark?: boolean }) {
  const { building, buildings, locked, colorOf, setBuilding } = useBuilding();
  const toast = useToast();

  if (locked || buildings.length < 2) {
    return (
      <span className={clsx("h-9 items-center gap-2 rounded-md px-3 text-sm font-medium", onDark ? "bg-white/10 text-white ring-1 ring-white/15" : "bg-white text-gray-800 ring-1 ring-gray-300", wide ? "flex w-full" : "inline-flex")}>
        <span className="size-2 rounded-full" style={{ background: colorOf(building.id) }} aria-hidden />
        {building.name}
        {locked && <Lock className={clsx("size-3.5", onDark ? "text-white/55" : "text-gray-400")} aria-label="Your building" />}
      </span>
    );
  }

  return (
    <div role="radiogroup" aria-label="Building" className={clsx("rounded-lg p-1", onDark ? "bg-black/15 ring-1 ring-white/10" : "bg-white ring-1 ring-gray-300", wide ? "flex w-full" : "inline-flex")}>
      {buildings.map((b) => {
        const active = b.id === building.id;
        return (
          <button
            key={b.id}
            role="radio"
            aria-checked={active}
            onClick={() => {
              if (active) return;
              setBuilding(b.id);
              toast(`Switched to ${b.name}`);
            }}
            className={clsx(
              "inline-flex items-center gap-2 rounded-md font-medium whitespace-nowrap transition",
              wide && "flex-1 justify-center",
              compact ? "h-8 px-2.5 text-[13px]" : "h-9 px-4 text-sm",
              onDark
                ? active
                  ? "bg-white text-brand-900"
                  : "text-white/70 hover:bg-white/10 hover:text-white"
                : active
                  ? "bg-gray-900 text-white"
                  : "text-gray-600 hover:bg-gray-100 hover:text-gray-900",
            )}
          >
            <span
              className={clsx("size-2 rounded-full", active && !onDark && "ring-2 ring-white/30")}
              style={{ background: colorOf(b.id) }}
              aria-hidden
            />
            {b.name}
          </button>
        );
      })}
    </div>
  );
}
