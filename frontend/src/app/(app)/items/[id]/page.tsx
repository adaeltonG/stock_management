"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { ArrowLeft, Archive, ImagePlus, Pencil, Printer, SlidersHorizontal, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { dateTime, money, movementLabel, num, qty } from "@/lib/format";
import { useBuilding } from "@/lib/building";
import type { Item, Movement } from "@/lib/types";
import { Badge, Button, Card, Field, Input, Loading, Modal, Table } from "@/components/ui";
import { ItemForm } from "@/components/ItemForm";
import { Barcode } from "@/components/Barcode";
import { ItemPhoto } from "@/components/ItemPhoto";
import { useToast } from "@/components/toast";
import { useDialog } from "@/components/dialog";

export default function ItemDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const dialog = useDialog();
  const { building, colorOf } = useBuilding();
  const { can } = useAuth();
  const { data, mutate } = useSWR<{ item: Item & { movements: Movement[] } }>(`/items/${id}`);
  const [editing, setEditing] = useState(false);
  const [adjusting, setAdjusting] = useState(false);

  if (!data) return <Loading />;
  const item = data.item;
  const q = num(item.quantity);
  const low = num(item.reorderLevel) > 0 && q <= num(item.reorderLevel);

  async function archive() {
    if (!(await dialog.confirm({ title: `Remove "${item.name}"?`, message: "Items with history are archived (hidden), not deleted.", confirmLabel: "Remove", danger: true }))) return;
    try {
      const res = await api<{ archived: boolean }>(`/items/${id}`, { method: "DELETE" });
      toast(res.archived ? "Item archived" : "Item deleted");
      router.push("/items");
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  return (
    <>
      <Link href="/items" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-brand-700">
        <ArrowLeft className="size-4" /> Items
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{item.name}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {item.sku}
            {item.category ? ` · ${item.category.name}` : ""}
            {item.supplier ? ` · ${item.supplier.name}` : ""}
            {item.allBuildings === false ? ` · Only at ${(item.buildings ?? []).map((b) => b.name).join(", ")}` : ""}
          </p>
          {!item.active && <Badge color="gray">Archived</Badge>}
        </div>
        {can("MANAGER") && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setAdjusting(true)}>
              <SlidersHorizontal className="size-4" /> Adjust stock
            </Button>
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit
            </Button>
            {item.active && (
              <Button variant="ghost" onClick={archive} aria-label="Archive item">
                <Archive className="size-4" />
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-sm text-gray-500">In stock · {building.name}</p>
          <p className={`mt-1 text-3xl font-bold tabular-nums ${q <= 0 ? "text-red-600" : low ? "text-amber-600" : ""}`}>
            {qty(q)} <span className="text-base font-medium text-gray-500">{item.unit}</span>
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-gray-500">Reorder level · {building.name}</p>
          <p className="mt-1 text-3xl font-bold tabular-nums">{qty(item.reorderLevel)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-gray-500">Cost per {item.unit}</p>
          <p className="mt-1 text-3xl font-bold tabular-nums">{money(item.costPrice)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm text-gray-500">Stock value</p>
          <p className="mt-1 text-3xl font-bold tabular-nums">{money(q * num(item.costPrice))}</p>
        </Card>
      </div>

      {item.stocks && item.stocks.length > 1 && (
        <Card className="mb-6 flex flex-wrap items-center gap-x-8 gap-y-2 px-5 py-3 text-sm">
          <span className="font-medium text-gray-500">All buildings</span>
          {item.stocks.map((s) => (
            <span key={s.building.id} className={s.building.id === building.id ? "font-semibold text-gray-900" : "text-gray-600"}>
              <span className="mr-2 inline-block size-2 rounded-full" style={{ background: colorOf(s.building.id) }} aria-hidden />
              {s.building.name} <span className="tabular-nums">{qty(s.quantity)}</span> {item.unit}
            </span>
          ))}
          <span className="ml-auto text-gray-500">
            Total <span className="font-semibold text-gray-900 tabular-nums">{qty(item.stocks.reduce((t, s) => t + num(s.quantity), 0))}</span> {item.unit}
          </span>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
        <PhotoCard item={item} canEdit={can("MANAGER")} onChanged={() => mutate()} />
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">Barcode</h2>
          {item.barcode ? (
            <Barcode value={item.barcode} />
          ) : (
            <>
              <p className="mb-2 text-sm text-gray-500">No barcode set. A label can use the SKU instead:</p>
              <Barcode value={item.sku} />
            </>
          )}
          <Link href={`/items/labels?ids=${item.id}`}>
            <Button variant="secondary" className="mt-3 w-full">
              <Printer className="size-4" /> Print labels
            </Button>
          </Link>
          {item.description && <p className="mt-4 whitespace-pre-line text-sm text-gray-600">{item.description}</p>}
        </Card>
        </div>

        <Card className="lg:col-span-2">
          <h2 className="px-5 pt-5 font-semibold">History</h2>
          {item.movements.length === 0 ? (
            <p className="p-5 text-sm text-gray-500">No movements yet.</p>
          ) : (
            <Table className="mt-2">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th className="text-right">Change</th>
                  <th className="text-right">Balance</th>
                  <th className="hidden md:table-cell">By / reason</th>
                </tr>
              </thead>
              <tbody>
                {item.movements.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap text-gray-600">{dateTime(m.createdAt)}</td>
                    <td>
                      <Badge color={m.type === "IN" ? "green" : m.type === "OUT" ? "amber" : "blue"}>{movementLabel[m.type]}</Badge>
                    </td>
                    <td className={`text-right font-semibold tabular-nums ${num(m.quantity) < 0 ? "text-red-600" : "text-brand-700"}`}>
                      {num(m.quantity) > 0 ? "+" : ""}
                      {qty(m.quantity)}
                    </td>
                    <td className="text-right tabular-nums">{qty(m.quantityAfter)}</td>
                    <td className="hidden text-gray-600 md:table-cell">
                      {m.user?.name ?? "—"}
                      {(m.reason || m.reference) && (
                        <span className="block text-xs text-gray-400">{[m.reason, m.reference].filter(Boolean).join(" · ")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      <ItemForm item={item} open={editing} onClose={() => setEditing(false)} onSaved={() => mutate()} />
      <AdjustModal item={item} open={adjusting} onClose={() => setAdjusting(false)} onDone={() => mutate()} />
    </>
  );
}

function PhotoCard({ item, canEdit, onChanged }: { item: Item; canEdit: boolean; onChanged: () => void }) {
  const toast = useToast();
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("image", file);
      await api(`/items/${item.id}/image`, { form });
      toast("Photo saved");
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await dialog.confirm({ title: "Remove this photo?", confirmLabel: "Remove", danger: true }))) return;
    try {
      await api(`/items/${item.id}/image`, { method: "DELETE" });
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  const packs = item.packs ?? [];
  return (
    <Card className="overflow-hidden">
      <ItemPhoto item={item} className="aspect-square w-full p-4" />
      <div className="space-y-3 p-4">
        <p className="text-sm text-gray-600">
          <span className="font-medium text-gray-900">Comes as:</span> single {item.unit}
          {packs.map((p) => `, ${p.name.includes(qty(p.size)) ? p.name : `${p.name} of ${qty(p.size)}`}`).join("")}
        </p>
        {canEdit && (
          <div className="flex gap-2">
            <label className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 hover:bg-gray-50 ${busy ? "pointer-events-none opacity-50" : ""}`}>
              <ImagePlus className="size-4" /> {busy ? "Saving…" : item.image ? "Replace photo" : "Add photo"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            </label>
            {item.image && (
              <Button size="sm" variant="ghost" onClick={remove} aria-label="Remove photo">
                <Trash2 className="size-4" />
              </Button>
            )}
          </div>
        )}
        {canEdit && !item.image && <p className="text-xs text-gray-500">Staff pick items by photo in the employee app.</p>}
      </div>
    </Card>
  );
}

function AdjustModal({ item, open, onClose, onDone }: { item: Item; open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [newQty, setNewQty] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/items/${item.id}/adjust`, { body: { newQuantity: num(newQty), reason } });
      toast("Stock adjusted");
      setNewQty("");
      setReason("");
      onDone();
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust stock"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="adjust-form" loading={busy}>
            Save adjustment
          </Button>
        </>
      }
    >
      <form id="adjust-form" onSubmit={submit} className="space-y-4 short:space-y-3">
        <p className="text-sm text-gray-600">
          Currently <strong>{qty(item.quantity)} {item.unit}</strong> in stock. Enter the correct quantity.
        </p>
        <Field label="Correct quantity">
          <Input type="number" inputMode="decimal" step="any" min="0" required autoFocus value={newQty} onChange={(e) => setNewQty(e.target.value)} />
        </Field>
        <Field label="Reason">
          <Input required placeholder="e.g. Damaged, expired, found extra" value={reason} onChange={(e) => setReason(e.target.value)} list="reasons" />
          <datalist id="reasons">
            {["Damaged", "Expired", "Breakage", "Found extra", "Counting error", "Theft / loss", "Returned to supplier"].map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </Field>
      </form>
    </Modal>
  );
}
