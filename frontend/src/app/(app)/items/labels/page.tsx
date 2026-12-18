"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Printer, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { Item } from "@/lib/types";
import { Barcode } from "@/components/Barcode";
import { ItemPicker } from "@/components/ItemPicker";
import { Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { RequireRole } from "@/components/Shell";

type Row = { item: Item; copies: number };

export default function LabelsPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [size, setSize] = useState<"small" | "large">("small");
  const [showPrice, setShowPrice] = useState(false);

  useEffect(() => {
    const ids = new URLSearchParams(window.location.search).get("ids");
    if (!ids) return;
    Promise.all(ids.split(",").map((id) => api<{ item: Item }>(`/items/${id}`).then((r) => r.item).catch(() => null))).then((items) =>
      setRows(items.filter((i): i is Item => !!i).map((item) => ({ item, copies: 1 }))),
    );
  }, []);

  const add = (item: Item | null) => {
    if (!item) return;
    setRows((r) => (r.some((x) => x.item.id === item.id) ? r : [...r, { item, copies: 1 }]));
  };

  const labels = rows.flatMap((r) => Array.from({ length: r.copies }, () => r.item));

  return (
    <RequireRole min="MANAGER">
      <div className="no-print">
        <Link href="/items" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-brand-700">
          <ArrowLeft className="size-4" /> Items
        </Link>
        <PageHeader
          title="Print barcode labels"
          subtitle="Stick these on shelves or products so staff can scan them when taking stock."
          actions={
            <Button onClick={() => window.print()} disabled={labels.length === 0}>
              <Printer className="size-4" /> Print {labels.length} label{labels.length === 1 ? "" : "s"}
            </Button>
          }
        />
        <Card className="mb-6 p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Field label="Add item">
                <ItemPicker value={null} onChange={add} />
              </Field>
            </div>
            <Field label="Label size">
              <Select value={size} onChange={(e) => setSize(e.target.value as "small" | "large")}>
                <option value="small">Small (3 per row)</option>
                <option value="large">Large (2 per row)</option>
              </Select>
            </Field>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-brand-700" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
            Show SKU on label
          </label>
          {rows.length > 0 && (
            <ul className="mt-4 divide-y divide-gray-100 rounded-lg border border-gray-200">
              {rows.map((r, i) => (
                <li key={r.item.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="flex-1 truncate text-sm font-medium">{r.item.name}</span>
                  <span className="text-xs text-gray-500">Copies</span>
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    className="h-9 w-20"
                    value={r.copies}
                    onChange={(e) => setRows((all) => all.map((x, j) => (j === i ? { ...x, copies: Math.max(1, Number(e.target.value) || 1) } : x)))}
                  />
                  <button onClick={() => setRows((all) => all.filter((_, j) => j !== i))} className="p-2 text-gray-400 hover:text-red-600" aria-label="Remove">
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {labels.length > 0 && <h2 className="mb-3 font-semibold">Preview</h2>}
      </div>

      <div className={`grid gap-2 print:gap-1 ${size === "small" ? "grid-cols-3" : "grid-cols-2"}`}>
        {labels.map((item, i) => (
          <div key={i} className="flex break-inside-avoid flex-col items-center rounded border border-dashed border-gray-300 bg-white p-2 text-center print:border-gray-200">
            <p className={`line-clamp-2 font-semibold ${size === "small" ? "text-xs" : "text-sm"}`}>{item.name}</p>
            <Barcode value={item.barcode || item.sku} height={size === "small" ? 36 : 50} fontSize={size === "small" ? 11 : 13} width={size === "small" ? 1.3 : 1.7} />
            {showPrice && <p className="text-[10px] text-gray-500">{item.sku}</p>}
          </div>
        ))}
      </div>
    </RequireRole>
  );
}
