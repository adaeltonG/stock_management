"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Search, X } from "lucide-react";
import { qs } from "@/lib/api";
import { qty } from "@/lib/format";
import type { Item } from "@/lib/types";
import { useDebounced } from "./ui";

type Picked = { id: string; name: string; sku: string; unit?: string };

/** Search-as-you-type item selector. */
export function ItemPicker({
  value,
  onChange,
  placeholder = "Search item name, SKU or barcode…",
  autoFocus,
  initialQuery = "",
}: {
  value: Picked | null;
  onChange: (item: Item | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(query, 200);
  const box = useRef<HTMLDivElement>(null);
  const { data } = useSWR<{ items: Item[] }>(open && debounced.trim() ? `/items${qs({ q: debounced, pageSize: 8 })}` : null);
  const results = data?.items ?? [];

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (value) {
    return (
      <div className="flex h-11 items-center justify-between gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3">
        <span className="min-w-0 truncate text-sm">
          <span className="font-semibold text-gray-900">{value.name}</span>{" "}
          <span className="text-gray-500">{value.sku}</span>
        </span>
        <button type="button" onClick={() => onChange(null)} className="shrink-0 rounded p-1 text-gray-500 hover:bg-brand-100" aria-label="Clear item">
          <X className="size-4" />
        </button>
      </div>
    );
  }

  const choose = (item: Item) => {
    onChange(item);
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
      <input
        value={query}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, results.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter" && results[active]) {
            e.preventDefault();
            choose(results[active]);
          }
        }}
        placeholder={placeholder}
        className="h-11 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 placeholder:text-gray-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
      />
      {open && debounced.trim() && (
        <div className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
          {results.length === 0 ? (
            <p className="px-3 py-3 text-sm text-gray-500">{data ? "No matching items" : "Searching…"}</p>
          ) : (
            results.map((item, i) => (
              <button
                type="button"
                key={item.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(item)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm ${i === active ? "bg-brand-50" : "hover:bg-gray-50"}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{item.name}</span>
                  <span className="text-xs text-gray-500">
                    {item.sku}
                    {item.barcode ? ` · ${item.barcode}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-gray-500">
                  {qty(item.quantity)} {item.unit}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
