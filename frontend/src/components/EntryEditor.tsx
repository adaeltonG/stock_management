"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import useSWR, { useSWRConfig } from "swr";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, ImageIcon, PanelRightClose, PanelRightOpen, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { api, errorMessage, notifyEntriesChanged } from "@/lib/api";
import { withBase } from "@/lib/base";
import { money, num, packName, priceText, qty, units } from "@/lib/format";
import type { Item, ItemPack, StockEntry, Supplier } from "@/lib/types";
import { useAuth } from "@/lib/auth";
import { Button, Card, Field, Input, MoneyInput, Select, Textarea } from "./ui";
import { ItemPicker } from "./ItemPicker";
import { ItemPhoto } from "./ItemPhoto";
import { ItemForm, type ItemPreset } from "./ItemForm";
import { useToast } from "./toast";
import { useDialog } from "@/components/dialog";

type LineItem = { id: string; name: string; sku: string; unit?: string; image?: string | null; packs?: ItemPack[]; costPrice?: string };
type Suggestion = LineItem & { score: number };
type Line = {
  key: string;
  serverId?: string;
  item: LineItem | null;
  description: string;
  /** Packs, as on the invoice. */
  quantity: string;
  /** Price of one pack. */
  unitCost: string;
  /** Units in one pack (1 = singles). */
  packSize: number;
  flagged: boolean;
};

let keySeq = 0;
const newLine = (): Line => ({ key: `n${keySeq++}`, item: null, description: "", quantity: "", unitCost: "", packSize: 1, flagged: false });

/** Pack sizes a line can be counted in: singles, the item's packs, and whatever the invoice said. */
/** Screens wide enough to show the invoice photo beside the lines and still keep each line on one row. */
const ROOM_FOR_PHOTO = "(min-width: 1536px)";

function useRoomForPhoto() {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(ROOM_FOR_PHOTO);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(ROOM_FOR_PHOTO).matches,
    () => false,
  );
}

/** Whether the invoice photo panel shows beside the lines: open on big screens, folded on laptops, until toggled. */
export function usePhotoFold(hasPhoto: boolean) {
  const roomForPhoto = useRoomForPhoto();
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = hasPhoto && (choice ?? roomForPhoto);
  return { open, toggle: () => setChoice(!open) };
}

/** Shows or hides the invoice photo panel; only on screens where the panel sits beside the lines. */
export function PhotoToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button size="sm" variant={open ? "outline" : "secondary"} className="hidden xl:inline-flex" onClick={onToggle} aria-pressed={open}>
      {open ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
      {open ? "Hide invoice photo" : "Invoice photo"}
    </Button>
  );
}

function packOptions(l: Line) {
  const unit = l.item?.unit ?? "unit";
  const opts = [{ size: 1, label: `Single ${unit}` }];
  for (const p of l.item?.packs ?? []) if (num(p.size) > 1) opts.push({ size: num(p.size), label: `${p.name} (${qty(p.size)})` });
  if (!opts.some((o) => o.size === l.packSize)) opts.push({ size: l.packSize, label: `Pack of ${qty(l.packSize)}` });
  return opts;
}

/** A starting point for a new item made from an invoice line. */
function presetFrom(l: Line, supplierId: string): ItemPreset {
  const text = l.description.replace(/^[A-Z]{1,4}\d[A-Z0-9]{2,10}\s+/, ""); // supplier stock code
  const name = text
    .replace(/\s*-?\s*\b\d{1,3}\s*[x×]\s*\d+(?:[.,]\d+)?\s*[a-z]{0,3}\b/i, "") // "- 12x330ml"
    .replace(/\s*-\s*$/, "")
    .trim();
  const size = text.match(/\b\d{1,3}\s*[x×]\s*(\d+(?:[.,]\d+)?\s*[a-z]{0,3})\b/i)?.[1]?.replace(/\s/g, "");
  const words = text.toLowerCase();
  const unit =
    ["can", "bottle", "bag", "bar", "pot", "pack", "box", "jar", "tub", "carton", "pouch"].find((u) => new RegExp(`\\b${u}s?\\b`).test(words)) ??
    (/\d\s?ml\b/.test(words) ? "bottle" : /crisps|popcorn|chips|nuts?\b|mix\b|bites/.test(words) ? "bag" : "each");
  const price = num(l.unitCost) / (l.packSize || 1);
  return {
    name: size && !name.toLowerCase().includes(size.toLowerCase()) ? `${name} ${size}` : name,
    unit,
    supplierId: supplierId || undefined,
    costPrice: price ? Math.round(price * 100) / 100 : undefined,
    packs: l.packSize > 1 ? [{ name: `Case ${l.packSize}`, size: l.packSize }] : [],
  };
}

/**
 * Edit a delivery. `staff` mode is the employee app: no new suppliers, items or cost updates, and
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
  const { can } = useAuth();
  const { mutate } = useSWRConfig();
  const { data: sups, mutate: refreshSups } = useSWR<{ suppliers: Supplier[] }>("/suppliers");
  const [supplierId, setSupplierId] = useState(entry?.supplierId ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(entry?.invoiceNumber ?? "");
  const [invoiceDate, setInvoiceDate] = useState(entry?.invoiceDate?.slice(0, 10) ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [vat, setVat] = useState(entry?.invoiceVat != null ? priceText(entry.invoiceVat) : "");
  const [showNotes, setShowNotes] = useState(Boolean(entry?.notes));
  const [updateCosts, setUpdateCosts] = useState(true);
  const [creating, setCreating] = useState<{ key: string; preset: ItemPreset } | null>(null);
  const [lines, setLines] = useState<Line[]>(() =>
    entry?.lines?.length
      ? entry.lines.map((l) => ({
          key: l.id,
          serverId: l.id,
          item: l.item ?? null,
          description: l.description ?? "",
          quantity: String(num(l.quantity)),
          unitCost: priceText(l.unitCost),
          packSize: num(l.packSize) || 1,
          flagged: Boolean(l.flagged),
        }))
      : [newLine(), newLine(), newLine()],
  );
  const [busy, setBusy] = useState<"save" | "post" | "submit" | null>(null);

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const pick = (l: Line, item: LineItem | null) =>
    update(l.key, {
      item,
      flagged: false,
      // Fill the price from the item's cost when the line has none.
      unitCost: item && !num(l.unitCost) && num(item.costPrice) ? priceText(Math.round(num(item.costPrice) * l.packSize * 100) / 100) : l.unitCost,
    });

  const used = lines.filter((l) => l.item || l.description.trim() || num(l.quantity) > 0);
  const total = used.reduce((s, l) => s + num(l.quantity) * num(l.unitCost), 0);
  const needItem = used.filter((l) => !l.item).length;
  const canCreateItems = !staff && can("MANAGER");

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
        invoiceVat: vat.trim() ? num(vat) : null,
        lines: used.map((l) => ({
          itemId: l.item?.id ?? null,
          description: l.description || l.item?.name || null,
          quantity: num(l.quantity),
          unitCost: num(l.unitCost),
          packSize: l.packSize || 1,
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

  async function removeLine(l: Line) {
    const filled = l.item || l.description.trim() || num(l.quantity) > 0;
    if (filled && !(await dialog.confirm({ title: "Remove this line?", message: l.item?.name ?? l.description, confirmLabel: "Remove", danger: true }))) return;
    setLines((ls) => ls.filter((x) => x.key !== l.key));
  }

  const hasPhoto = Boolean(entry?.hasImage || entry?.ocrText);
  // Beside the lines on big screens; folded away on laptops until asked for, so lines keep one row.
  const photo = usePhotoFold(hasPhoto);
  const photoOpen = photo.open;

  return (
    <div className="grid gap-5 xl:grid-cols-3 xl:gap-6">
      <div className={clsx("min-w-0 space-y-5", photoOpen ? "xl:col-span-2" : "xl:col-span-3")}>
        {entry?.hasImage && <InvoiceThumb entry={entry} />}

        <Card className="p-4 sm:p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Supplier" className="sm:col-span-2">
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
            <Field label="Invoice number">
              <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
            </Field>
            <Field label="Invoice date">
              <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </Field>
          </div>
        </Card>

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-t-lg border-b border-gray-100 bg-white px-4 py-3 sm:px-5 xl:sticky xl:top-0 xl:z-10">
            <div>
              <h2 className="font-semibold">Items received</h2>
            </div>
            <div className="flex items-center gap-3">
              {used.length > 0 && (
                <p className="text-sm text-gray-500">
                  {used.length} line{used.length === 1 ? "" : "s"}
                  {needItem > 0 && <span className="font-medium text-amber-800"> · {needItem} need{needItem === 1 ? "s" : ""} an item</span>}
                </p>
              )}
              {hasPhoto && <PhotoToggle open={photoOpen} onToggle={photo.toggle} />}
            </div>
          </div>

          <div className="@container">
          {/* Wide enough for one row per line: column headings instead of a label on every field. */}
          <div className="hidden border-b border-gray-100 px-4 py-2 text-xs font-medium text-gray-500 sm:px-5 @3xl:grid @3xl:grid-cols-[2.75rem_minmax(0,1fr)_5rem_10rem_7.5rem_6rem_2rem] @3xl:gap-x-3">
            <span className="col-start-2">Item</span>
            <span>Quantity</span>
            <span>Comes as</span>
            <span>Price</span>
            <span className="text-right">Line total</span>
          </div>
          <ul className="divide-y divide-gray-100">
            {lines.map((l) => (
              <LineRow
                key={l.key}
                line={l}
                suggestions={l.serverId && !l.item ? suggestions[l.serverId] : undefined}
                onChange={(patch) => update(l.key, patch)}
                onPick={(item) => pick(l, item)}
                onRemove={() => removeLine(l)}
                onCreate={canCreateItems && !l.item && l.description ? () => setCreating({ key: l.key, preset: presetFrom(l, supplierId) }) : undefined}
              />
            ))}
          </ul>
          </div>

          <div className="border-t border-gray-100 px-4 py-3 sm:px-5">
            <Button variant="ghost" onClick={() => setLines((ls) => [...ls, newLine()])}>
              <Plus className="size-4" /> Add line
            </Button>
          </div>
          <InvoiceTotals total={total} vat={vat} onVat={setVat} entry={entry} />
        </Card>

        <Card className="p-4 sm:p-5">
          {showNotes ? (
            <Field label="Notes">
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={staff ? "Anything your manager should know, e.g. a missing or damaged item" : undefined} />
            </Field>
          ) : (
            <button type="button" onClick={() => setShowNotes(true)} className="text-sm font-medium text-brand-700">
              + Add a note
            </button>
          )}
          {!staff && (
            <label className="mt-4 flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand-700" checked={updateCosts} onChange={(e) => setUpdateCosts(e.target.checked)} />
              Update each item&apos;s cost price to the price on this delivery
            </label>
          )}
          {needItem > 0 && !staff && (
            <p className="mt-4 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              Choose a stock item for every line before adding to stock{canCreateItems ? ", or use “New item” to add it to your catalogue" : ""}.
            </p>
          )}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            {entry && (
              <Button variant="ghost" className="text-red-600 sm:mr-auto" onClick={discard}>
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

      {entry && photoOpen && (
        <div className="hidden xl:block">
          <InvoicePanel entry={entry} />
        </div>
      )}

      {canCreateItems && (
        <ItemForm
          open={creating !== null}
          preset={creating?.preset}
          onClose={() => setCreating(null)}
          onSaved={(item: Item) => {
            const target = lines.find((x) => x.key === creating?.key);
            if (target) pick(target, item);
            setCreating(null);
            toast(`${item.name} added to your items`);
          }}
        />
      )}
    </div>
  );
}

function LineRow({
  line: l,
  suggestions,
  onChange,
  onPick,
  onRemove,
  onCreate,
}: {
  line: Line;
  suggestions?: Suggestion[];
  onChange: (patch: Partial<Line>) => void;
  onPick: (item: LineItem | null) => void;
  onRemove: () => void;
  onCreate?: () => void;
}) {
  const unit = l.item?.unit ?? "unit";
  const inPacks = l.packSize > 1;
  const lineTotal = num(l.quantity) * num(l.unitCost);
  const filled = l.description || num(l.quantity) > 0;
  const needsItem = !l.item && filled;

  return (
    <li className={clsx("px-4 py-4 sm:px-5 @3xl:grid @3xl:grid-cols-[2.75rem_minmax(0,1fr)_5rem_10rem_7.5rem_6rem_2rem] @3xl:items-start @3xl:gap-x-3 @3xl:py-3", needsItem && "bg-amber-50/50")}>
      <div className="flex gap-3 @3xl:contents">
        {l.item ? (
          <ItemPhoto item={l.item} className="size-12 shrink-0 rounded-md sm:size-14 @3xl:col-start-1 @3xl:row-start-1 @3xl:size-11 short:@3xl:size-9" />
        ) : (
          <div className="flex size-12 shrink-0 items-center justify-center rounded-md border border-dashed border-amber-300 bg-white text-amber-500 sm:size-14 @3xl:col-start-1 @3xl:row-start-1 @3xl:size-11 short:@3xl:size-9">
            <ImageIcon className="size-5" />
          </div>
        )}
        <div className="min-w-0 flex-1 @3xl:contents">
          <div className="@3xl:col-start-2 @3xl:row-start-1">
            <ItemPicker value={l.item} onChange={onPick} placeholder={filled ? "Which stock item is this?" : "Search item name, SKU or barcode…"} />
          </div>
          {l.description && (!l.item || l.description !== l.item.name) && (
            <p className="mt-1.5 text-xs leading-snug text-gray-500 @3xl:col-span-5 @3xl:col-start-2 @3xl:row-start-2">
              <span className="text-gray-400">On invoice:</span> <span className="text-gray-700">{l.description}</span>
            </p>
          )}
          {(suggestions?.length || onCreate) && !l.item ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 @3xl:col-span-5 @3xl:col-start-2 @3xl:row-start-3">
              {suggestions?.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onPick(s)}
                  className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-white px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-50"
                >
                  <Sparkles className="size-3 text-brand-600" /> {s.name}
                </button>
              ))}
              {onCreate && (
                <button
                  type="button"
                  onClick={onCreate}
                  className="inline-flex items-center gap-1 rounded-full border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:border-gray-400"
                >
                  <Plus className="size-3" /> New item
                </button>
              )}
            </div>
          ) : null}
        </div>
        <button type="button" onClick={onRemove} className="-mr-2 -mt-1 self-start p-2 text-gray-400 hover:text-red-600 @3xl:col-start-7 @3xl:row-start-1 @3xl:m-0 @3xl:mt-1 short:@3xl:mt-0" aria-label="Remove line">
          <Trash2 className="size-4" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,7rem)_minmax(0,12rem)_minmax(0,8rem)_1fr] sm:items-end sm:pl-17 @3xl:contents">
        <label className="@3xl:col-start-3 @3xl:row-start-1">
          <span className="mb-1 block text-xs font-medium text-gray-500 @3xl:sr-only">Quantity</span>
          <Input type="number" inputMode="decimal" step="any" min="0" value={l.quantity} onChange={(e) => onChange({ quantity: e.target.value })} />
        </label>
        <label className="@3xl:col-start-4 @3xl:row-start-1">
          <span className="mb-1 block text-xs font-medium text-gray-500 @3xl:sr-only">Comes as</span>
          <div className="relative">
            <Select value={String(l.packSize)} onChange={(e) => onChange({ packSize: Number(e.target.value) || 1 })} className="appearance-none pr-8">
              {packOptions(l).map((o) => (
                <option key={o.size} value={o.size}>
                  {o.label}
                </option>
              ))}
            </Select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          </div>
        </label>
        <label className="@3xl:col-start-5 @3xl:row-start-1">
          <span className="mb-1 block text-xs font-medium text-gray-500 @3xl:sr-only">Price {inPacks ? `per ${packName(l.packSize, l.item?.packs).toLowerCase()}` : "each"}</span>
          <MoneyInput
            placeholder="0.00"
            value={l.unitCost}
            onChange={(e) => onChange({ unitCost: e.target.value })}
            onBlur={() => l.unitCost.trim() && onChange({ unitCost: priceText(l.unitCost) })}
          />
        </label>
        <div className="flex flex-col items-end justify-end text-right @3xl:col-start-6 @3xl:row-start-1">
          <span className="text-xs text-gray-500 @3xl:hidden">Line total</span>
          <span className="flex h-11 items-center font-semibold tabular-nums short:@3xl:h-9">{money(lineTotal)}</span>
        </div>
      </div>

      {(inPacks && num(l.quantity) > 0) || l.flagged ? (
        <div className="mt-2 space-y-1 text-xs sm:pl-17 @3xl:col-span-5 @3xl:col-start-2 @3xl:row-start-4 @3xl:pl-0">
          {inPacks && num(l.quantity) > 0 && (
            <p className="text-gray-600">
              Adds <span className="font-semibold text-gray-900">{units(num(l.quantity) * l.packSize, unit)}</span> to stock
              <span className="hidden @3xl:inline"> · price per {packName(l.packSize, l.item?.packs).toLowerCase()}</span>
            </p>
          )}
          {l.flagged && (
            <p className="flex items-center gap-1 font-medium text-amber-800">
              <AlertTriangle className="size-3.5" /> Couldn&apos;t double-check this line. Compare it with the invoice.
            </p>
          )}
        </div>
      ) : null}
    </li>
  );
}

/**
 * The delivery's totals laid out as on an invoice (before VAT, VAT, total with VAT),
 * checked against the totals printed on a scanned invoice.
 */
function InvoiceTotals({ total, vat, onVat, entry }: { total: number; vat: string; onVat: (v: string) => void; entry?: StockEntry }) {
  const printedNet = entry?.invoiceNet != null ? num(entry.invoiceNet) : null;
  const printedGross = entry?.invoiceTotal != null ? num(entry.invoiceTotal) : null;
  const vatAmount = num(vat);
  const gross = total + vatAmount;
  // Delivery prices are before VAT, so check the lines against the invoice's net total.
  const target = printedNet ?? (printedGross !== null && vat.trim() ? printedGross - vatAmount : null);
  const netDiff = target !== null ? Math.round((total - target) * 100) / 100 : null;
  const grossDiff = printedGross !== null && vat.trim() ? Math.round((gross - printedGross) * 100) / 100 : null;

  let check: { ok: boolean; text: string } | null = null;
  if (netDiff !== null && netDiff !== 0) {
    check = {
      ok: false,
      text: `The invoice says ${money(target)} before VAT. These lines come to ${money(Math.abs(netDiff))} ${netDiff > 0 ? "more" : "less"}, so a line may be missing or misread.`,
    };
  } else if (grossDiff !== null && grossDiff !== 0) {
    check = { ok: false, text: `The invoice total with VAT is ${money(printedGross)}. Check the VAT amount.` };
  } else if (netDiff === 0 || grossDiff === 0) {
    check = { ok: true, text: "Matches the invoice." };
  }

  return (
    <div className="border-t border-gray-100 bg-gray-50/60 px-4 py-3 sm:px-5">
      <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-gray-600">Before VAT</dt>
          <dd className="tabular-nums">{money(total)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-gray-600">
            <label htmlFor="invoice-vat">VAT</label>
          </dt>
          <dd>
            <MoneyInput
              id="invoice-vat"
              placeholder="0.00"
              value={vat}
              onChange={(e) => onVat(e.target.value)}
              onBlur={() => vat.trim() && onVat(priceText(vat))}
              wrapperClassName="ml-auto w-28"
              className="h-10! text-right tabular-nums"
            />
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-gray-200 pt-2">
          <dt className="font-semibold text-gray-900">Total with VAT</dt>
          <dd className="text-lg font-bold tabular-nums">{money(gross)}</dd>
        </div>
      </dl>
      {check && (
        <p className={clsx("mt-2 flex items-start gap-1.5 text-sm", check.ok ? "text-brand-800" : "text-amber-900")}>
          {check.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
          <span>{check.text}</span>
        </p>
      )}
    </div>
  );
}

/** Small screens: the invoice photo at the top, to check the lines against. */
function InvoiceThumb({ entry }: { entry: StockEntry }) {
  const src = withBase(`/api/stock-entries/${entry.id}/image`);
  return (
    <a href={src} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-2 pr-4 active:bg-gray-50 xl:hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="size-14 rounded object-cover object-top" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">Invoice photo</span>
        <span className="block text-xs text-gray-500">Tap to open it full size and compare</span>
      </span>
    </a>
  );
}

export function InvoicePanel({ entry }: { entry: StockEntry }) {
  const [showText, setShowText] = useState(false);
  return (
    <div className="space-y-4 xl:sticky xl:top-6">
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
