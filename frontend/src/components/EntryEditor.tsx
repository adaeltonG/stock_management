"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import { CheckCircle2, FileText, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { api, errorMessage, notifyEntriesChanged } from "@/lib/api";
import { withBase } from "@/lib/base";
import { money, num } from "@/lib/format";
import type { StockEntry, Supplier } from "@/lib/types";
import { Button, Card, Field, Input, Select, Textarea } from "./ui";
import { ItemPicker } from "./ItemPicker";
import { useToast } from "./toast";
import { useDialog } from "@/components/dialog";

type Suggestion = { id: string; name: string; sku: string; score: number };
type Line = {
  key: string;
  serverId?: string;
  item: { id: string; name: string; sku: string; unit?: string } | null;
  description: string;
  quantity: string;
  unitCost: string;
};

let keySeq = 0;
const newLine = (): Line => ({ key: `n${keySeq++}`, item: null, description: "", quantity: "", unitCost: "" });

/**
 * Edit a delivery. `staff` mode is the employee app: no new suppliers or cost updates, and
 * instead of adding to stock the delivery is sent to a manager for approval.
 */
export function EntryEditor({
  entry,
  suggestions = {},
  mode = "manager",
}: {
  entry?: StockEntry;
  suggestions?: Record<string, Suggestion[]>;
  mode?: "manager" | "staff";
}) {
  const staff = mode === "staff";
  const home = staff ? "/staff/invoice" : "/stock-in";
  const router = useRouter();
  const toast = useToast();
  const dialog = useDialog();
  const { mutate } = useSWRConfig();
  const { data: sups, mutate: refreshSups } = useSWR<{ suppliers: Supplier[] }>("/suppliers");
  const [supplierId, setSupplierId] = useState(entry?.supplierId ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(entry?.invoiceNumber ?? "");
  const [invoiceDate, setInvoiceDate] = useState(entry?.invoiceDate?.slice(0, 10) ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [updateCosts, setUpdateCosts] = useState(true);
  const [lines, setLines] = useState<Line[]>(() =>
    entry?.lines?.length
      ? entry.lines.map((l) => ({
          key: l.id,
          serverId: l.id,
          item: l.item ?? null,
          description: l.description ?? "",
          quantity: String(num(l.quantity)),
          unitCost: String(num(l.unitCost)),
        }))
      : [newLine(), newLine(), newLine()],
  );
  const [busy, setBusy] = useState<"save" | "post" | "submit" | null>(null);

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + num(l.quantity) * num(l.unitCost), 0);

  async function addSupplier() {
    const name = await dialog.prompt({ title: "New supplier", placeholder: "Supplier name", confirmLabel: "Add supplier" });
    if (!name) return;
    try {
      const { supplier } = await api<{ supplier: Supplier }>("/suppliers", { body: { name } });
      await refreshSups();
      setSupplierId(supplier.id);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  async function save(action: "save" | "post" | "submit") {
    const post = action === "post";
    const used = lines.filter((l) => l.item || l.description.trim() || num(l.quantity) > 0);
    if (action !== "save" && used.length === 0) {
      toast("Add at least one item", "error");
      return;
    }
    setBusy(action);
    try {
      const body = {
        supplierId: supplierId || null,
        invoiceNumber: invoiceNumber || null,
        invoiceDate: invoiceDate || null,
        notes: notes || null,
        lines: used.map((l) => ({
          itemId: l.item?.id ?? null,
          description: l.description || l.item?.name || null,
          quantity: num(l.quantity),
          unitCost: num(l.unitCost),
        })),
        post,
        updateCosts,
        submit: action === "submit",
      };
      const res = entry
        ? await api<{ entry: StockEntry }>(`/stock-entries/${entry.id}`, { method: "PATCH", body })
        : await api<{ entry: StockEntry }>("/stock-entries", { body });
      // Refresh cached data so the delivery, list, dashboard and sidebar badge show the new state.
      await mutate((key) => typeof key === "string" && (key.startsWith("/stock-entries") || key.startsWith("/items") || key === "/dashboard"));
      notifyEntriesChanged();
      // Approving an employee's delivery: carry on with the next one if more are waiting.
      if (post && entry?.submittedAt) {
        const waiting = await api<{ total: number }>("/stock-entries?status=WAITING&pageSize=1").catch(() => ({ total: 0 }));
        if (waiting.total > 0) {
          toast(`Stock updated. ${waiting.total} more waiting for approval`);
          router.push("/stock-in?status=WAITING");
          return;
        }
      }
      toast(post ? "Stock updated" : action === "submit" ? "Sent to your manager for approval" : staff ? "Saved" : "Draft saved");
      router.push(post ? `/stock-in/${res.entry.id}` : home);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(null);
    }
  }

  async function discard() {
    if (!entry || !(await dialog.confirm({ title: "Delete this draft?", message: "The lines you entered will be lost.", confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/stock-entries/${entry.id}`, { method: "DELETE" });
      toast("Draft deleted");
      notifyEntriesChanged();
      router.push(home);
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className={entry?.hasImage || entry?.ocrText ? "xl:col-span-2" : "xl:col-span-3"}>
        <Card className="mb-6 p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Supplier" className="lg:col-span-2">
              <div className="flex gap-2">
                <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">— Choose supplier —</option>
                  {sups?.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
                {!staff && (
                  <Button type="button" variant="secondary" onClick={addSupplier}>
                    New
                  </Button>
                )}
              </div>
            </Field>
            <Field label="Invoice / delivery note #">
              <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
            </Field>
            <Field label="Invoice date">
              <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </Field>
          </div>
        </Card>

        <Card>
          <div className="border-b border-gray-100 px-5 py-3">
            <h2 className="font-semibold">Items received</h2>
            {entry?.source === "INVOICE_SCAN" && (
              <p className="text-sm text-gray-500">
                Read from the invoice photo. Check each line, and choose the matching stock item where it&apos;s missing.
              </p>
            )}
          </div>
          <div className="divide-y divide-gray-100">
            {lines.map((l) => {
              const sug = l.serverId && !l.item ? suggestions[l.serverId] : undefined;
              return (
                <div key={l.key} className={`grid gap-3 p-4 md:grid-cols-12 ${!l.item && (l.description || num(l.quantity)) ? "bg-amber-50/60" : ""}`}>
                  <div className="md:col-span-6">
                    <ItemPicker value={l.item} onChange={(item) => update(l.key, { item, unitCost: item && !num(l.unitCost) ? String(num(item.costPrice)) : l.unitCost })} />
                    {l.description && (!l.item || l.description !== l.item.name) && (
                      <p className="mt-1 text-xs text-gray-500">
                        On invoice: <span className="font-medium text-gray-700">{l.description}</span>
                      </p>
                    )}
                    {sug && sug.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Sparkles className="size-3.5 text-brand-600" />
                        {sug.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => update(l.key, { item: s })}
                            className="rounded-full border border-brand-200 bg-white px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-50"
                          >
                            {s.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-3 md:col-span-6 md:grid-cols-12">
                    <label className="md:col-span-3">
                      <span className="mb-1 block text-xs font-medium text-gray-500 md:hidden">Qty</span>
                      <Input type="number" inputMode="decimal" step="any" min="0" placeholder="Qty" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
                    </label>
                    <label className="md:col-span-4">
                      <span className="mb-1 block text-xs font-medium text-gray-500 md:hidden">Unit cost</span>
                      <Input type="number" inputMode="decimal" step="0.01" min="0" placeholder="Unit cost" value={l.unitCost} onChange={(e) => update(l.key, { unitCost: e.target.value })} />
                    </label>
                    <div className="flex items-center justify-end gap-2 md:col-span-5">
                      <span className="text-sm font-semibold tabular-nums">{money(num(l.quantity) * num(l.unitCost))}</span>
                      <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="p-2 text-gray-400 hover:text-red-600" aria-label="Remove line">
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
            <Button variant="ghost" onClick={() => setLines((ls) => [...ls, newLine()])}>
              <Plus className="size-4" /> Add line
            </Button>
            <p className="text-lg font-bold tabular-nums">Total {money(total)}</p>
          </div>
        </Card>

        <Card className="mt-6 p-5">
          <Field label="Notes">
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {!staff && (
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-brand-700" checked={updateCosts} onChange={(e) => setUpdateCosts(e.target.checked)} />
              Update each item&apos;s cost price to the price on this delivery
            </label>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {entry && (
              <Button variant="ghost" className="mr-auto text-red-600" onClick={discard}>
                Delete draft
              </Button>
            )}
            <Button variant="outline" size="lg" loading={busy === "save"} disabled={!!busy} onClick={() => save("save")}>
              {staff ? "Save for later" : "Save as draft"}
            </Button>
            {staff ? (
              <Button size="lg" loading={busy === "submit"} disabled={!!busy} onClick={() => save("submit")}>
                <Send className="size-5" /> Send for approval
              </Button>
            ) : (
              <Button size="lg" loading={busy === "post"} disabled={!!busy} onClick={() => save("post")}>
                <CheckCircle2 className="size-5" /> Add to stock
              </Button>
            )}
          </div>
        </Card>
      </div>

      {entry && (entry.hasImage || entry.ocrText) && <InvoicePanel entry={entry} />}
    </div>
  );
}

export function InvoicePanel({ entry }: { entry: StockEntry }) {
  const [showText, setShowText] = useState(false);
  return (
    <div className="space-y-4">
      {entry.hasImage && (
        <Card className="overflow-hidden">
          <a href={withBase(`/api/stock-entries/${entry.id}/image`)} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={withBase(`/api/stock-entries/${entry.id}/image`)} alt="Invoice photo" className="w-full" />
          </a>
        </Card>
      )}
      {entry.ocrText && (
        <Card className="p-4">
          <button onClick={() => setShowText((s) => !s)} className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <FileText className="size-4" /> {showText ? "Hide" : "Show"} text read from photo
          </button>
          {showText && <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-3 text-xs text-gray-700">{entry.ocrText}</pre>}
        </Card>
      )}
    </div>
  );
}
