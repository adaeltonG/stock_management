"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import useSWR from "swr";
import clsx from "clsx";
import { ArrowLeft, Camera, CameraOff, Check, FileText, Search } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { dateTime, money, num, qty } from "@/lib/format";
import type { StockTake, StockTakeLine } from "@/lib/types";
import { Badge, Button, Card, Input, Loading, Modal, Select } from "@/components/ui";
import { NumberPad } from "@/components/NumberPad";
import { CameraScanner, scanFeedback, useKeyboardScanner } from "@/components/scanner";
import { useToast } from "@/components/toast";
import { useDialog } from "@/components/dialog";

type Filter = "all" | "todo" | "done" | "diff";

export default function CountPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { can } = useAuth();
  const { data, mutate } = useSWR<{ stockTake: StockTake }>(`/stock-takes/${id}`, { revalidateOnFocus: false });
  const [lines, setLines] = useState<StockTakeLine[]>([]);
  const [filter, setFilter] = useState<Filter>("todo");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<StockTakeLine | null>(null);
  const [camera, setCamera] = useState(false);
  const [scanAdds, setScanAdds] = useState(false);
  const [finishing, setFinishing] = useState(false);

  const [syncedData, setSyncedData] = useState(data);
  if (data !== syncedData) {
    setSyncedData(data);
    if (data) setLines(data.stockTake.lines ?? []);
  }

  const take = data?.stockTake;
  const editable = take?.status === "IN_PROGRESS";

  const save = useCallback(
    async (line: StockTakeLine, body: { countedQty: number | null } | { add: number }) => {
      // Optimistic update so tapping feels instant on the iPad.
      const prev = line.countedQty;
      const optimistic =
        "add" in body ? String(Math.max(0, num(line.countedQty) + body.add)) : body.countedQty === null ? null : String(body.countedQty);
      setLines((ls) => ls.map((l) => (l.itemId === line.itemId ? { ...l, countedQty: optimistic } : l)));
      try {
        const res = await api<{ line: StockTakeLine }>(`/stock-takes/${id}/lines/${line.itemId}`, { method: "PUT", body });
        setLines((ls) => ls.map((l) => (l.itemId === line.itemId ? { ...l, countedQty: res.line.countedQty, countedBy: res.line.countedBy } : l)));
      } catch (e) {
        setLines((ls) => ls.map((l) => (l.itemId === line.itemId ? { ...l, countedQty: prev } : l)));
        toast(errorMessage(e), "error");
      }
    },
    [id, toast],
  );

  const onScan = useCallback(
    async (code: string) => {
      const c = code.trim().toLowerCase();
      let line = lines.find((l) => l.item.barcode?.toLowerCase() === c || l.item.sku.toLowerCase() === c);
      if (!line) {
        // Item may not be part of this count yet (e.g. different category): look it up and add it.
        try {
          const { item } = await api<{ item: StockTakeLine["item"] & { id: string } }>(`/items/lookup?code=${encodeURIComponent(code)}`);
          line = { id: `new-${item.id}`, itemId: item.id, expectedQty: item.quantity, countedQty: null, countedAt: null, item };
          setLines((ls) => [...ls, line!]);
        } catch (e) {
          scanFeedback(false);
          toast(errorMessage(e), "error");
          return;
        }
      }
      scanFeedback(true);
      if (scanAdds) {
        save(line, { add: 1 });
        toast(`${line.item.name}: ${qty(num(line.countedQty) + 1)}`);
      } else {
        setEditing(line);
      }
    },
    [lines, scanAdds, save, toast],
  );

  useKeyboardScanner(onScan, editable && !editing);

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    lines.forEach((l) => l.item.category && map.set(l.item.category.id, l.item.category.name));
    return [...map].sort((a, b) => a[1].localeCompare(b[1]));
  }, [lines]);

  const counted = lines.filter((l) => l.countedQty !== null).length;
  const pct = lines.length ? Math.round((counted / lines.length) * 100) : 0;

  const visible = lines.filter((l) => {
    if (category && l.item.category?.id !== category) return false;
    if (search) {
      const s = search.toLowerCase();
      if (!l.item.name.toLowerCase().includes(s) && !l.item.sku.toLowerCase().includes(s) && !(l.item.barcode ?? "").includes(s)) return false;
    }
    const sys = num(editable ? l.item.quantity : l.expectedQty);
    if (filter === "todo") return l.countedQty === null;
    if (filter === "done") return l.countedQty !== null;
    if (filter === "diff") return l.countedQty !== null && num(l.countedQty) !== sys;
    return true;
  });

  if (!take) return <Loading />;

  return (
    <>
      <Link href="/stock-take" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-brand-700">
        <ArrowLeft className="size-4" /> Stock takes
      </Link>

      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{take.name}</h1>
          <p className="text-sm text-gray-500">
            {editable ? "In progress" : take.status === "COMPLETED" ? `Completed ${dateTime(take.completedAt)} by ${take.completedBy?.name ?? "—"}` : "Cancelled"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can("MANAGER") && (
            <Link href={`/reports?report=stock-take-variance&stockTakeId=${take.id}`}>
              <Button variant="outline">
                <FileText className="size-4" /> Variance report
              </Button>
            </Link>
          )}
          {editable && can("MANAGER") && (
            <Button onClick={() => setFinishing(true)}>
              <Check className="size-4" /> Finish
            </Button>
          )}
        </div>
      </div>

      {/* Progress */}
      <Card className="mb-4 p-4">
        <div className="flex items-center justify-between text-sm font-medium">
          <span>
            {counted} of {lines.length} counted
          </span>
          <span className="text-brand-700">{pct}%</span>
        </div>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </Card>

      {editable && (
        <Card className="mb-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" variant={camera ? "outline" : "secondary"} onClick={() => setCamera((c) => !c)}>
              {camera ? <CameraOff className="size-5" /> : <Camera className="size-5" />} {camera ? "Stop camera" : "Scan barcodes"}
            </Button>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-brand-700" checked={scanAdds} onChange={(e) => setScanAdds(e.target.checked)} />
              Each scan adds 1 (count by scanning every unit)
            </label>
          </div>
          {camera && (
            <div className="mt-4 max-w-xl">
              <CameraScanner onScan={onScan} paused={!!editing} />
            </div>
          )}
        </Card>
      )}

      {/* Filters */}
      <div className="sticky top-[60px] z-10 -mx-4 mb-4 bg-(--paper)/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 lg:top-14">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["todo", `To count (${lines.length - counted})`],
              ["done", `Counted (${counted})`],
              ["diff", "Differences"],
              ["all", "All"],
            ] as [Filter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={clsx(
                "h-11 rounded-md px-4 text-sm font-medium transition",
                filter === key ? "bg-gray-900 text-white" : "bg-white text-gray-700 ring-1 ring-inset ring-gray-300 hover:bg-gray-50",
              )}
            >
              {label}
            </button>
          ))}
          {categories.length > 1 && (
            <Select className="h-11 w-auto" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {categories.map(([cid, name]) => (
                <option key={cid} value={cid}>
                  {name}
                </option>
              ))}
            </Select>
          )}
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            <Input className="pl-9" placeholder="Find item" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
      </div>

      {/* Tiles */}
      {visible.length === 0 ? (
        <p className="py-16 text-center text-gray-500">{filter === "todo" ? "Everything here has been counted. 🎉" : "Nothing to show."}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((l) => {
            const sys = num(editable ? l.item.quantity : l.expectedQty);
            const isCounted = l.countedQty !== null;
            const diff = isCounted ? Math.round((num(l.countedQty) - sys) * 1000) / 1000 : 0;
            return (
              <div
                key={l.itemId}
                className={clsx(
                  "flex overflow-hidden rounded-2xl border-2 bg-white shadow-sm",
                  !isCounted ? "border-gray-200" : diff === 0 ? "border-brand-500" : "border-amber-400",
                )}
              >
                <button
                  disabled={!editable}
                  onClick={() => setEditing(l)}
                  className="flex min-w-0 flex-1 flex-col items-start p-4 text-left active:bg-gray-50 disabled:cursor-default"
                >
                  <span className="line-clamp-2 font-semibold leading-snug text-gray-900">{l.item.name}</span>
                  <span className="mt-0.5 text-xs text-gray-500">
                    {l.item.sku}
                    {l.item.category ? ` · ${l.item.category.name}` : ""}
                  </span>
                  <span className="mt-3 flex w-full items-end justify-between gap-2">
                    <span className="text-sm text-gray-500">
                      System: <span className="font-semibold text-gray-700 tabular-nums">{qty(sys)}</span> {l.item.unit}
                    </span>
                    {isCounted && diff !== 0 && <Badge color="amber">{diff > 0 ? `+${qty(diff)}` : qty(diff)}</Badge>}
                  </span>
                </button>
                <div className="flex w-28 shrink-0 flex-col border-l border-gray-100">
                  <button
                    disabled={!editable}
                    onClick={() => setEditing(l)}
                    className={clsx(
                      "flex flex-1 flex-col items-center justify-center px-2 active:bg-gray-50",
                      isCounted ? (diff === 0 ? "bg-brand-50" : "bg-amber-50") : "",
                    )}
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Counted</span>
                    <span className={clsx("text-3xl font-bold tabular-nums", isCounted ? "text-gray-900" : "text-gray-300")}>
                      {isCounted ? qty(l.countedQty) : "—"}
                    </span>
                  </button>
                  {editable && !isCounted && (
                    <button
                      onClick={() => save(l, { countedQty: sys })}
                      className="flex h-12 items-center justify-center gap-1 border-t border-gray-100 text-sm font-semibold text-brand-700 active:bg-brand-50"
                      aria-label={`${l.item.name} matches system quantity`}
                    >
                      <Check className="size-4" /> Matches
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <NumberPad
        key={editing?.itemId ?? "closed"}
        open={!!editing}
        title={editing?.item.name ?? ""}
        subtitle={editing ? `${editing.item.sku}${editing.countedBy ? ` · last counted by ${editing.countedBy.name}` : ""}` : undefined}
        initial={editing?.countedQty !== null && editing?.countedQty !== undefined ? String(num(editing.countedQty)) : ""}
        expected={editing ? num(editing.item.quantity) : undefined}
        unit={editing?.item.unit}
        onClose={() => setEditing(null)}
        onSave={(v) => {
          if (editing) save(editing, { countedQty: v });
          setEditing(null);
        }}
      />

      <FinishModal
        open={finishing}
        onClose={() => setFinishing(false)}
        lines={lines}
        onDone={() => {
          mutate();
          router.refresh();
        }}
        id={take.id}
      />
    </>
  );
}

function FinishModal({ open, onClose, lines, id, onDone }: { open: boolean; onClose: () => void; lines: StockTakeLine[]; id: string; onDone: () => void }) {
  const toast = useToast();
  const dialog = useDialog();
  const [uncounted, setUncounted] = useState<"ignore" | "zero">("ignore");
  const [busy, setBusy] = useState(false);
  const counted = lines.filter((l) => l.countedQty !== null);
  const diffs = counted.filter((l) => num(l.countedQty) !== num(l.item.quantity));
  const value = diffs.reduce((s, l) => s + (num(l.countedQty) - num(l.item.quantity)) * num(l.item.costPrice), 0);

  async function finish() {
    setBusy(true);
    try {
      const res = await api<{ adjusted: number }>(`/stock-takes/${id}/complete`, { body: { uncounted } });
      toast(`Stock take finished. ${res.adjusted} item${res.adjusted === 1 ? "" : "s"} corrected.`);
      onClose();
      onDone();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!(await dialog.confirm({ title: "Cancel this stock take?", message: "Counts are kept for reference, but stock levels won't change.", confirmLabel: "Cancel stock take", cancelLabel: "Keep counting", danger: true }))) return;
    try {
      await api(`/stock-takes/${id}/cancel`, { method: "POST" });
      toast("Stock take cancelled");
      onClose();
      onDone();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Finish stock take"
      footer={
        <>
          <Button variant="ghost" className="mr-auto text-red-600" onClick={cancel}>
            Cancel stock take
          </Button>
          <Button variant="outline" onClick={onClose}>
            Keep counting
          </Button>
          <Button onClick={finish} loading={busy}>
            Finish & update stock
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-gray-50 p-3">
            <p className="text-2xl font-bold">{counted.length}</p>
            <p className="text-xs text-gray-500">of {lines.length} counted</p>
          </div>
          <div className="rounded-xl bg-amber-50 p-3">
            <p className="text-2xl font-bold">{diffs.length}</p>
            <p className="text-xs text-gray-500">differences</p>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <p className={`text-2xl font-bold ${value < 0 ? "text-red-600" : ""}`}>{money(value)}</p>
            <p className="text-xs text-gray-500">value change</p>
          </div>
        </div>
        {counted.length < lines.length && (
          <div>
            <p className="mb-2 text-sm font-medium">{lines.length - counted.length} items were not counted. What should happen to them?</p>
            <Select value={uncounted} onChange={(e) => setUncounted(e.target.value as "ignore" | "zero")}>
              <option value="ignore">Leave their stock as it is</option>
              <option value="zero">Set them to zero (none on the shelf)</option>
            </Select>
          </div>
        )}
        <p className="text-sm text-gray-500">Stock for every counted item will be set to the counted quantity. This can&apos;t be undone.</p>
      </div>
    </Modal>
  );
}
