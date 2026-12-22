"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { useBuilding } from "@/lib/building";

type Named = { id: string; name: string };

/**
 * Dropdown with tick boxes to pick buildings. An empty list means "All",
 * which also covers buildings added later.
 */
export function BuildingsSelect({
  value,
  onChange,
  extra = [],
  id,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  /** Buildings already on the item that this user may not see in the switcher list. */
  extra?: Named[];
  id?: string;
}) {
  const { buildings, colorOf } = useBuilding();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // Capture phase: the modal stops mousedown from bubbling out of the dialog.
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away, true);
    return () => document.removeEventListener("mousedown", away, true);
  }, [open]);

  const options = [...buildings, ...extra.filter((b) => !buildings.some((x) => x.id === b.id))];
  const names = value.map((v) => options.find((b) => b.id === v)?.name).filter(Boolean);
  const all = value.length === 0;
  const toggle = (bid: string) => onChange(value.includes(bid) ? value.filter((v) => v !== bid) : [...value, bid]);

  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation(); // close the list, not the whole form
          setOpen(false);
        }
      }}
    >
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-full items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-left text-gray-900 hover:border-gray-400 focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-600/15 short:h-9"
      >
        {!all && (
          <span className="flex shrink-0 -space-x-0.5" aria-hidden>
            {value.map((v) => (
              <span key={v} className="size-2 rounded-full ring-2 ring-white" style={{ background: colorOf(v) }} />
            ))}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{all ? "All" : names.join(", ")}</span>
        <ChevronDown className={clsx("size-4 shrink-0 text-gray-500 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div role="listbox" aria-multiselectable="true" className="absolute inset-x-0 top-full z-20 mt-1 rounded-md border border-gray-200 bg-white p-1 shadow-lg">
          <Option checked={all} onClick={() => onChange([])}>
            All
          </Option>
          <div className="my-1 border-t border-gray-100" />
          {options.map((b) => (
            <Option key={b.id} checked={value.includes(b.id)} onClick={() => toggle(b.id)}>
              <span className="size-2 rounded-full" style={{ background: colorOf(b.id) }} aria-hidden />
              {b.name}
            </Option>
          ))}
        </div>
      )}
    </div>
  );
}

function Option({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={checked}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-left text-sm text-gray-800 hover:bg-gray-100"
    >
      <span
        className={clsx(
          "flex size-4 shrink-0 items-center justify-center rounded border",
          checked ? "border-brand-700 bg-brand-700 text-white" : "border-gray-300 bg-white",
        )}
      >
        {checked && <Check className="size-3" strokeWidth={3} />}
      </span>
      {children}
    </button>
  );
}
