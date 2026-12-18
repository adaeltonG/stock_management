"use client";

import { useCallback, useState } from "react";
import { Camera, CameraOff, Minus, Plus, ScanLine, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { num, qty } from "@/lib/format";
import type { Item } from "@/lib/types";
import { Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { ItemPicker } from "@/components/ItemPicker";
import { CameraScanner, scanFeedback, useKeyboardScanner } from "@/components/scanner";
import { useToast } from "@/components/toast";

type Line = { item: Item; quantity: number };

const REASONS = ["General use", "Kitchen / production", "Sale", "Wastage / damaged", "Sent to another site", "Staff use", "Other"];

export default function TakeStockPage() {
  const toast = useToast();
  const [lines, setLines] = useState<Line[]>([]);
  const [camera, setCamera] = useState(false);
  const [code, setCode] = useState("");
  const [reason, setReason] = useState(REASONS[0]);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const addItem = useCallback((item: Item, amount = 1) => {
    setLines((ls) => {
      const existing = ls.find((l) => l.item.id === item.id);
      if (existing) return ls.map((l) => (l.item.id === item.id ? { ...l, quantity: l.quantity + amount } : l));
      return [{ item, quantity: amount }, ...ls];
    });
    setFlash(item.id);
    setTimeout(() => setFlash(null), 600);
  }, []);

  const lookup = useCallback(
    async (raw: string) => {
      const c = raw.trim();
      if (!c) return;
      try {
        const { item } = await api<{ item: Item }>(`/items/lookup?code=${encodeURIComponent(c)}`);
        scanFeedback(true);
        addItem(item);
      } catch (e) {
        scanFeedback(false);
        toast(errorMessage(e), "error");
      }
    },
    [addItem, toast],
  );

  useKeyboardScanner(lookup);

  const setQty = (id: string, q: number) => setLines((ls) => ls.map((l) => (l.item.id === id ? { ...l, quantity: Math.max(0, q) } : l)));
  const remove = (id: string) => setLines((ls) => ls.filter((l) => l.item.id !== id));

  async function submit() {
    const valid = lines.filter((l) => l.quantity > 0);
    if (!valid.length) return;
    setBusy(true);
    try {
      await api("/movements/withdraw", {
        body: { lines: valid.map((l) => ({ itemId: l.item.id, quantity: l.quantity })), reason, reference: reference || undefined },
      });
      const total = valid.reduce((s, l) => s + l.quantity, 0);
      toast(`Done: ${qty(total)} unit${total === 1 ? "" : "s"} taken from stock`);
      setLines([]);
      setReference("");
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const totalUnits = lines.reduce((s, l) => s + l.quantity, 0);

  return (
    <>
      <PageHeader title="Take stock out" subtitle="Scan barcodes or search, set quantities, then confirm." />

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-2">
          <Card className="p-4">
            <Button size="xl" variant={camera ? "outline" : "primary"} className="w-full" onClick={() => setCamera((c) => !c)}>
              {camera ? <CameraOff className="size-6" /> : <Camera className="size-6" />}
              {camera ? "Stop camera" : "Scan with camera"}
            </Button>
            {camera && (
              <div className="mt-4">
                <CameraScanner onScan={lookup} />
                <p className="mt-2 text-center text-xs text-gray-500">Point the camera at a barcode. Each scan adds one.</p>
              </div>
            )}
            <form
              className="mt-4 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                lookup(code);
                setCode("");
              }}
            >
              <div className="relative flex-1">
                <ScanLine className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
                <Input
                  data-scanner="true"
                  placeholder="Type barcode / SKU and press Enter"
                  className="pl-9"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <Button type="submit" variant="secondary">
                Add
              </Button>
            </form>
            <p className="mt-2 text-xs text-gray-500">Handheld USB/Bluetooth scanners work anywhere on this page.</p>
          </Card>

          <Card className="p-4">
            <Field label="Or search by name">
              <ItemPicker value={null} onChange={(item) => item && addItem(item)} />
            </Field>
          </Card>
        </div>

        <div className="lg:col-span-3">
          <Card>
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <h2 className="font-semibold">Items to take ({lines.length})</h2>
              {lines.length > 0 && (
                <button onClick={() => setLines([])} className="text-sm font-medium text-gray-500 hover:text-red-600">
                  Clear all
                </button>
              )}
            </div>
            {lines.length === 0 ? (
              <p className="px-4 py-14 text-center text-gray-500">Scan or search for items to add them here.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {lines.map((l) => {
                  const available = num(l.item.quantity);
                  const over = l.quantity > available;
                  return (
                    <li key={l.item.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 transition-colors ${flash === l.item.id ? "bg-brand-100" : ""}`}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{l.item.name}</p>
                        <p className={`text-sm ${over ? "font-medium text-red-600" : "text-gray-500"}`}>
                          {qty(available)} {l.item.unit} available{over ? " (not enough)" : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setQty(l.item.id, l.quantity - 1)}
                          className="flex size-12 items-center justify-center rounded-xl bg-gray-100 text-gray-700 active:bg-gray-200"
                          aria-label="Less"
                        >
                          <Minus className="size-5" />
                        </button>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="any"
                          value={l.quantity}
                          onChange={(e) => setQty(l.item.id, num(e.target.value))}
                          className="h-12 w-20 rounded-xl border border-gray-300 text-center text-lg font-bold tabular-nums focus:border-brand-600 focus:outline-none"
                        />
                        <button
                          onClick={() => setQty(l.item.id, l.quantity + 1)}
                          className="flex size-12 items-center justify-center rounded-xl bg-brand-100 text-brand-800 active:bg-brand-200"
                          aria-label="More"
                        >
                          <Plus className="size-5" />
                        </button>
                        <button onClick={() => remove(l.item.id)} className="ml-1 p-2 text-gray-400 hover:text-red-600" aria-label="Remove">
                          <Trash2 className="size-5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="space-y-4 border-t border-gray-100 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Reason">
                  <Select value={reason} onChange={(e) => setReason(e.target.value)}>
                    {REASONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Note / reference (optional)">
                  <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. order #, table, job" />
                </Field>
              </div>
              <Button size="xl" className="w-full" disabled={totalUnits <= 0} loading={busy} onClick={submit}>
                Take {qty(totalUnits)} unit{totalUnits === 1 ? "" : "s"} out of stock
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
