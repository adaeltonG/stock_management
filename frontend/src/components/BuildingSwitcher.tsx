"use client";

import clsx from "clsx";
import { Lock } from "lucide-react";
import { useBuilding } from "@/lib/building";
import { useToast } from "./toast";

/** Segmented control to flip between buildings; a fixed label for users tied to one building. */
export function BuildingSwitcher({ compact, wide }: { compact?: boolean; wide?: boolean }) {
  const { building, buildings, locked, colorOf, setBuilding } = useBuilding();
  const toast = useToast();

  if (locked || buildings.length < 2) {
    return (
      <span className={clsx("h-9 items-center gap-2 rounded-md bg-white px-3 text-sm font-medium text-gray-800 ring-1 ring-gray-300", wide ? "flex w-full" : "inline-flex")}>
        <span className="size-2 rounded-full" style={{ background: colorOf(building.id) }} aria-hidden />
        {building.name}
        {locked && <Lock className="size-3.5 text-gray-400" aria-label="Your building" />}
      </span>
    );
  }

  return (
    <div role="radiogroup" aria-label="Building" className={clsx("rounded-lg bg-white p-1 ring-1 ring-gray-300", wide ? "flex w-full" : "inline-flex")}>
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
              active ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900",
            )}
          >
            <span
              className={clsx("size-2 rounded-full", active && "ring-2 ring-white/30")}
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
