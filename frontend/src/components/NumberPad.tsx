"use client";

import { useEffect, useState } from "react";
import { Delete, X } from "lucide-react";
import { num, qty } from "@/lib/format";

/** Full-screen-friendly number pad for counting on an iPad. */
export function NumberPad({
  open,
  title,
  subtitle,
  initial,
  expected,
  unit,
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  initial: string;
  expected?: number;
  unit?: string;
  onSave: (value: number | null) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [fresh, setFresh] = useState(true);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9.]$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
      else if (e.key === "Enter") save();
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!open) return null;

  function press(k: string) {
    if (k === "back") {
      setValue((v) => v.slice(0, -1));
      setFresh(false);
      return;
    }
    setValue((v) => {
      const base = fresh ? "" : v;
      if (k === "." && base.includes(".")) return base;
      if (base.length >= 9) return base;
      return base === "0" && k !== "." ? k : base + k;
    });
    setFresh(false);
  }

  const step = (d: number) => {
    setValue((v) => String(Math.max(0, Math.round((num(v) + d) * 1000) / 1000)));
    setFresh(false);
  };

  function save() {
    onSave(value === "" ? null : num(value));
  }

  const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "back"];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onMouseDown={onClose}>
      <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold">{title}</h2>
            {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-full p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
            <X className="size-6" />
          </button>
        </div>

        <div className="mb-4 flex items-center gap-2">
          <button onClick={() => step(-1)} className="h-16 w-16 rounded-2xl bg-gray-100 text-3xl font-bold text-gray-700 active:bg-gray-200">
            −
          </button>
          <div className={`flex h-16 flex-1 items-center justify-center rounded-2xl border-2 text-4xl font-bold tabular-nums ${fresh ? "border-brand-300 text-gray-400" : "border-brand-600 text-gray-900"}`}>
            {value === "" ? <span className="text-gray-300">—</span> : value}
            {unit && <span className="ml-2 text-base font-medium text-gray-400">{unit}</span>}
          </div>
          <button onClick={() => step(1)} className="h-16 w-16 rounded-2xl bg-brand-100 text-3xl font-bold text-brand-800 active:bg-brand-200">
            +
          </button>
        </div>

        {expected !== undefined && (
          <button
            onClick={() => {
              setValue(String(expected));
              setFresh(false);
            }}
            className="mb-3 w-full rounded-xl bg-gray-50 py-2.5 text-sm font-medium text-gray-600 active:bg-gray-100"
          >
            System says {qty(expected)} {unit} · tap to use
          </button>
        )}

        <div className="grid grid-cols-3 gap-2">
          {keys.map((k) => (
            <button
              key={k}
              onClick={() => press(k)}
              className="flex h-16 items-center justify-center rounded-2xl bg-gray-100 text-2xl font-semibold text-gray-900 active:bg-gray-300"
              aria-label={k === "back" ? "Delete" : k}
            >
              {k === "back" ? <Delete className="size-7" /> : k}
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <button onClick={() => onSave(null)} className="h-14 rounded-2xl text-sm font-semibold text-gray-500 active:bg-gray-100">
            Clear count
          </button>
          <button onClick={save} className="col-span-2 h-14 rounded-2xl bg-brand-700 text-lg font-bold text-white active:bg-brand-800">
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
