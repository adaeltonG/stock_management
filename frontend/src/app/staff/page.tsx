"use client";

import { useCallback, useMemo, useState } from "react";
import useSWR from "swr";
import clsx from "clsx";
import { Minus, Plus, ScanLine, Search, Trash2, X } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { num, qty, units as unitsText } from "@/lib/format";
import type { Item, ItemPack } from "@/lib/types";
import { Button, Field, Input, Loading, Modal, Select } from "@/components/ui";
import { ItemPhoto } from "@/components/ItemPhoto";
import { CameraScanner, scanFeedback, useKeyboardScanner } from "@/components/scanner";
import { useToast } from "@/components/toast";
import { lineKey, unitsOf, useCart, type CartLine } from "@/components/staff/cart";

const REASONS = ["General use", "Kitchen / production", "Sale", "Wastage / damaged", "Sent to another site", "Staff use", "Other"];

const ITEMS_KEY = "/items?pageSize=1000&sort=name";

export default function StaffTakeOutPage() {
  const toast = useToast();
  const cart = useCart();
  const { data, mutate } = useSWR<{ items: Item[] }>(ITEMS_KEY);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("");
  const [open, setOpen] = useState<Item | null>(null);
  const [scanning, setScanning] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  const items = useMemo(() => data?.items ?? [], [data]);
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const i of items) if (i.category) seen.set(i.category.id, i.category.name);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [items]);

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (!category || i.categoryId === category) &&
        (!s || i.name.toLowerCase().includes(s) || i.sku.toLowerCase().includes(s) || i.barcode?.includes(s)),
    );
  }, [items, search, category]);

  // A barcode opens that item's sheet, from the camera or a handheld scanner.
  const lookup = useCallback(
    async (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      const local = items.find((i) => i.barcode === code || i.sku.toLowerCase() === code.toLowerCase());
      try {
        const item = local ?? (await api<{ item: Item }>(`/items/lookup?code=${encodeURIComponent(code)}`)).item;
        scanFeedback(true);
        setScanning(false);
        setOpen(item);
      } catch (e) {
        scanFeedback(false);
        toast(errorMessage(e), "error");
      }
    },
    [items, toast],
  );
  useKeyboardScanner(lookup, !open && !reviewing);

  const totalUnits = cart.lines.reduce((s, l) => s + unitsOf(l), 0);

  return (
    <>
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-3 bg-(--paper)/95 px-3 pb-3 pt-1 backdrop-blur sm:-mx-5 sm:px-5">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-gray-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items"
              className="h-12 w-full rounded-lg border border-gray-300 bg-white pl-10 pr-3 text-base placeholder:text-gray-400 focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-600/15"
            />
          </div>
          <button
            onClick={() => setScanning(true)}
            className="flex h-12 shrink-0 items-center gap-2 rounded-lg bg-gray-900 px-4 font-medium text-white active:bg-gray-800"
          >
            <ScanLine className="size-5" /> Scan
          </button>
        </div>
        {categories.length > 1 && (
          <div className="-mx-3 mt-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:-mx-5 sm:px-5">
            {[["", "All"] as [string, string], ...categories].map(([id, name]) => (
              <button
                key={id || "all"}
                onClick={() => setCategory(id)}
                className={clsx(
                  "h-9 shrink-0 rounded-full px-4 text-sm font-medium ring-1 ring-inset transition-colors",
                  category === id ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-700 ring-gray-300",
                )}
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </div>

      {!data ? (
        <Loading />
      ) : shown.length === 0 ? (
        <p className="py-16 text-center text-gray-500">{items.length ? "No items match your search." : "There are no items in stock yet."}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((item) => (
            <li key={item.id}>
              <Tile item={item} inList={cart.unitsFor(item.id)} onOpen={() => setOpen(item)} />
            </li>
          ))}
        </ul>
      )}

      {cart.lines.length > 0 && !open && !reviewing && (
        <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 px-3 pb-3">
          <button
            onClick={() => setReviewing(true)}
            className="mx-auto flex h-14 w-full max-w-md items-center justify-between rounded-xl bg-brand-700 px-5 text-white shadow-lg shadow-brand-950/20 active:bg-brand-800"
          >
            <span className="font-medium">
              {cart.lines.length} item{cart.lines.length === 1 ? "" : "s"} · {qty(totalUnits)} unit{totalUnits === 1 ? "" : "s"}
            </span>
            <span className="font-semibold">Review &rarr;</span>
          </button>
        </div>
      )}

      {open && <ItemSheet key={open.id} item={open} onClose={() => setOpen(null)} />}

      <Modal open={scanning} onClose={() => setScanning(false)} title="Scan a barcode">
        {scanning && <CameraScanner onScan={lookup} />}
        <p className="mt-3 text-center text-sm text-gray-500">Point the camera at the item&apos;s barcode.</p>
      </Modal>

      {reviewing && (
        <ReviewSheet
          onClose={() => setReviewing(false)}
          onEdit={(item) => {
            setReviewing(false);
            setOpen(item);
          }}
          onDone={async () => {
            setReviewing(false);
            await mutate();
          }}
        />
      )}
    </>
  );
}

function stockTone(item: Item) {
  const q = num(item.quantity);
  if (q <= 0) return "text-red-700";
  if (num(item.reorderLevel) > 0 && q <= num(item.reorderLevel)) return "text-amber-700";
  return "text-gray-500";
}

function Tile({ item, inList, onOpen }: { item: Item; inList: number; onOpen: () => void }) {
  const out = num(item.quantity) <= 0;
  return (
    <button
      onClick={onOpen}
      disabled={out}
      className={clsx(
        "relative flex w-full flex-col overflow-hidden rounded-lg border bg-white text-left transition active:scale-[0.98]",
        inList ? "border-brand-600 ring-2 ring-brand-600" : "border-gray-200",
        out && "opacity-55",
      )}
    >
      <ItemPhoto item={item} className="aspect-square w-full p-2" />
      {inList > 0 && (
        <span className="absolute right-2 top-2 rounded-full bg-brand-700 px-2.5 py-1 text-sm font-semibold text-white tabular-nums shadow">
          {qty(inList)}
        </span>
      )}
      <span className="flex flex-1 flex-col gap-0.5 p-2.5">
        <span className="line-clamp-2 text-[15px] font-medium leading-snug text-gray-900">{item.name}</span>
        <span className={clsx("mt-auto text-[13px]", stockTone(item))}>
          {out ? "Out of stock" : `${unitsText(item.quantity, item.unit)} left`}
        </span>
      </span>
    </button>
  );
}

/** Tap an item: choose Single or a pack, set how many, add it to the list. */
function ItemSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const cart = useCart();
  const packs = item.packs ?? [];
  const existing = (pack: ItemPack | null) => cart.lines.find((l) => l.key === lineKey(item.id, pack));
  // Open on the choice already in the list, if any.
  const [pack, setPack] = useState<ItemPack | null>(() => cart.lines.find((l) => l.item.id === item.id)?.pack ?? null);
  const [count, setCount] = useState(() => String(existing(pack)?.count ?? 1));

  const choose = (p: ItemPack | null) => {
    setPack(p);
    setCount(String(existing(p)?.count ?? 1));
  };

  const n = num(count);
  const size = pack ? num(pack.size) : 1;
  const units = n * size;
  const key = lineKey(item.id, pack);
  const available = num(item.quantity);
  const elsewhere = cart.unitsFor(item.id, key);
  const tooMany = units + elsewhere > available;
  const inList = existing(pack);

  const step = (d: number) => setCount(String(Math.max(0, Math.round((n + d) * 1000) / 1000)));

  return (
    <Modal open onClose={onClose} title={item.name}>
      <div className="flex gap-4">
        <ItemPhoto item={item} className="size-24 shrink-0 rounded-lg sm:size-28" />
        <div className="min-w-0 self-center">
          <p className={clsx("text-lg font-semibold", stockTone(item))}>{unitsText(available, item.unit)}</p>
          <p className="text-sm text-gray-500">in stock</p>
          {elsewhere > 0 && <p className="mt-1 text-sm text-brand-700">{unitsText(elsewhere, item.unit)} already in your list</p>}
        </div>
      </div>

      {packs.length > 0 && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-[13px] font-medium text-gray-600">Take as</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[null, ...packs].map((p) => {
              const on = (p?.id ?? null) === (pack?.id ?? null);
              return (
                <button
                  key={p?.id ?? "single"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => choose(p)}
                  className={clsx(
                    "flex min-h-16 flex-col items-center justify-center rounded-lg px-2 py-2 text-center ring-1 ring-inset transition-colors",
                    on ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-gray-800 ring-gray-300 active:bg-gray-50",
                  )}
                >
                  <span className="font-semibold">{p ? p.name : "Single"}</span>
                  <span className={clsx("text-xs", on ? "text-brand-100" : "text-gray-500")}>
                    {unitsText(p ? p.size : 1, item.unit)}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <div className="mt-5">
        <span className="mb-2 block text-[13px] font-medium text-gray-600">How many{pack ? ` ${pack.name.toLowerCase()}s` : ""}</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => step(-1)}
            disabled={n <= 0}
            className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-800 active:bg-gray-200 disabled:opacity-40"
            aria-label="One less"
          >
            <Minus className="size-7" />
          </button>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={count}
            onChange={(e) => setCount(e.target.value)}
            onFocus={(e) => e.target.select()}
            aria-label="Quantity"
            className="h-16 min-w-0 flex-1 rounded-xl border border-gray-300 text-center text-3xl font-semibold tabular-nums focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-600/15"
          />
          <button
            type="button"
            onClick={() => step(1)}
            className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-800 active:bg-brand-200"
            aria-label="One more"
          >
            <Plus className="size-7" />
          </button>
        </div>
        <p className={clsx("mt-2 min-h-5 text-center text-sm", tooMany ? "font-medium text-red-700" : "text-gray-500")}>
          {tooMany
            ? `Only ${unitsText(available - elsewhere, item.unit)} available`
            : pack && n > 0
              ? `= ${unitsText(units, item.unit)}`
              : ""}
        </p>
      </div>

      <div className="mt-4 flex gap-2">
        {inList && (
          <Button
            variant="outline"
            size="xl"
            className="w-auto px-5"
            onClick={() => {
              cart.remove(key);
              onClose();
            }}
            aria-label="Remove from list"
          >
            <Trash2 className="size-5" />
          </Button>
        )}
        <Button
          size="xl"
          className="flex-1"
          disabled={n <= 0 || tooMany}
          onClick={() => {
            cart.setLine(item, pack, n);
            onClose();
          }}
        >
          {inList ? "Update list" : "Add to list"}
        </Button>
      </div>
    </Modal>
  );
}

const describe = (l: CartLine) => (l.pack ? `${qty(l.count)} × ${l.pack.name} of ${qty(l.pack.size)}` : unitsText(l.count, l.item.unit));

/** Check the list, say why, and take it all out in one go. */
function ReviewSheet({ onClose, onEdit, onDone }: { onClose: () => void; onEdit: (item: Item) => void; onDone: () => Promise<void> }) {
  const toast = useToast();
  const cart = useCart();
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const total = cart.lines.reduce((s, l) => s + unitsOf(l), 0);

  async function submit() {
    setBusy(true);
    try {
      await api("/movements/withdraw", {
        body: {
          lines: cart.lines.map((l) => ({ itemId: l.item.id, quantity: unitsOf(l), detail: l.pack ? describe(l) : undefined })),
          reason,
          reference: note.trim() || undefined,
        },
      });
      toast(`Done: ${qty(total)} unit${total === 1 ? "" : "s"} taken out`);
      cart.clear();
      await onDone();
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Take out of stock"
      footer={
        <Button size="xl" className="w-full" loading={busy} disabled={!cart.lines.length} onClick={submit}>
          Take {qty(total)} unit{total === 1 ? "" : "s"} out
        </Button>
      }
    >
      {cart.lines.length === 0 ? (
        <p className="py-8 text-center text-gray-500">Your list is empty.</p>
      ) : (
        <ul className="-mx-5 divide-y divide-gray-100 border-y border-gray-100">
          {cart.lines.map((l) => (
            <li key={l.key} className="flex items-center gap-3 px-5 py-3">
              <button onClick={() => onEdit(l.item)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <ItemPhoto item={l.item} className="size-14 shrink-0 rounded-md" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{l.item.name}</span>
                  <span className="block text-sm text-gray-500">
                    {describe(l)}
                    {l.pack ? ` = ${unitsText(unitsOf(l), l.item.unit)}` : ""}
                  </span>
                </span>
              </button>
              <button onClick={() => cart.remove(l.key)} className="shrink-0 rounded-lg p-2.5 text-gray-400 active:bg-gray-100" aria-label={`Remove ${l.item.name}`}>
                <X className="size-5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 grid gap-3">
        <Field label="Reason">
          <Select value={reason} onChange={(e) => setReason(e.target.value)} className="h-12 text-base">
            {REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. event, room, order #" className="h-12 text-base" />
        </Field>
      </div>
    </Modal>
  );
}
