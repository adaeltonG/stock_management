"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Plus, ScanLine, X } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { num } from "@/lib/format";
import type { Category, Item, Supplier } from "@/lib/types";
import { Button, Field, Input, Modal, MoneyInput, Select } from "./ui";
import { CameraScanner, scanFeedback } from "./scanner";
import { BuildingsSelect } from "./BuildingsSelect";
import { useToast } from "./toast";
import { useDialog } from "@/components/dialog";
import { useBuilding } from "@/lib/building";

const UNITS = ["unit", "each", "piece", "box", "case", "pack", "bottle", "can", "pot", "bar", "bag", "kg", "g", "litre", "ml", "roll", "pair", "set"];

/** Description fills what is left of its row, after the per-building fields shown. */
const DESC_SPAN = ["sm:col-span-2 lg:col-span-3", "lg:col-span-2", "sm:col-span-2 lg:col-span-1"];

/** Values to start a new item with, e.g. from an invoice line. */
export type ItemPreset = Partial<{ name: string; unit: string; supplierId: string; costPrice: number; packs: { name: string; size: number }[] }>;

export function ItemForm({
  item,
  preset,
  open,
  onClose,
  onSaved,
}: {
  item?: Item | null;
  preset?: ItemPreset | null;
  open: boolean;
  onClose: () => void;
  onSaved: (item: Item) => void;
}) {
  const toast = useToast();
  const dialog = useDialog();
  const { building } = useBuilding();
  const { data: cats, mutate: refreshCats } = useSWR<{ categories: Category[] }>(open ? "/categories" : null);
  const { data: sups } = useSWR<{ suppliers: Supplier[] }>(open ? "/suppliers" : null);
  const [form, setForm] = useState(() => initial(item, preset));
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [lastItemId, setLastItemId] = useState(item?.id);
  const [lastPreset, setLastPreset] = useState(preset);

  // Reset the form when a different item (or a new preset) is opened.
  if (item?.id !== lastItemId || preset !== lastPreset) {
    setLastItemId(item?.id);
    setLastPreset(preset);
    setForm(initial(item, preset));
  }

  const set = (k: Exclude<keyof ReturnType<typeof initial>, "packs" | "buildingIds">) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function addCategory() {
    const name = await dialog.prompt({ title: "New category", placeholder: "Category name", confirmLabel: "Add category" });
    if (!name) return;
    try {
      const { category } = await api<{ category: Category }>("/categories", { body: { name } });
      await refreshCats();
      setForm((f) => ({ ...f, categoryId: category.id }));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  }

  // Reorder level and opening stock belong to the building in the switcher, so only ask when it is offered there.
  const here = form.buildingIds.length === 0 || form.buildingIds.includes(building.id);
  const startIds = initial(item).buildingIds;
  const availabilityChanged = form.buildingIds.length !== startIds.length || form.buildingIds.some((b) => !startIds.includes(b));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = {
        name: form.name,
        sku: form.sku || null,
        barcode: form.barcode || null,
        description: form.description || null,
        unit: form.unit || "unit",
        categoryId: form.categoryId || null,
        supplierId: form.supplierId || null,
        costPrice: num(form.costPrice),
        ...(here ? { reorderLevel: num(form.reorderLevel) } : {}),
        // Only sent when changed, so saving other fields never touches buildings this user can't see.
        ...(!item || availabilityChanged ? { buildingIds: form.buildingIds } : {}),
        packs: form.packs.filter((p) => p.name.trim() || p.size).map((p) => ({ name: p.name.trim(), size: num(p.size) })),
        ...(item ? {} : { quantity: here ? num(form.quantity) : 0 }),
      };
      const res = item
        ? await api<{ item: Item }>(`/items/${item.id}`, { method: "PATCH", body })
        : await api<{ item: Item }>("/items", { body });
      toast(item ? "Item updated" : "Item added");
      onSaved(res.item);
      if (!item) setForm(initial(null));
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
      title={item ? `Edit ${item.name}` : "Add item"}
      wide
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="item-form" loading={busy}>
            {item ? "Save changes" : "Add item"}
          </Button>
        </>
      }
    >
      <form id="item-form" onSubmit={submit} className="grid gap-4 short:gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Name *" className="sm:col-span-2">
          <Input required value={form.name} onChange={set("name")} autoFocus />
        </Field>
        <Field label="Available in" className="sm:col-span-2 lg:col-span-1">
          <BuildingsSelect value={form.buildingIds} onChange={(buildingIds) => setForm((f) => ({ ...f, buildingIds }))} extra={item?.buildings} />
        </Field>
        <Field label="SKU / code">
          <Input value={form.sku} onChange={set("sku")} placeholder={item ? undefined : "Automatic"} />
        </Field>
        <Field label="Barcode">
          <div className="flex gap-2">
            <Input value={form.barcode} onChange={set("barcode")} data-scanner="true" placeholder="Scan or type" />
            <Button type="button" variant="secondary" className="shrink-0 px-3" onClick={() => setScanning((s) => !s)} aria-label="Scan barcode with camera">
              <ScanLine className="size-5" />
            </Button>
          </div>
        </Field>
        {scanning && (
          <div className="sm:col-span-2 lg:col-span-3">
            <CameraScanner
              onScan={(code) => {
                scanFeedback();
                setForm((f) => ({ ...f, barcode: code }));
                setScanning(false);
              }}
            />
          </div>
        )}
        <Field label="Category">
          <div className="flex gap-2">
            <Select value={form.categoryId} onChange={set("categoryId")} className="min-w-0 flex-1">
              <option value="">No category</option>
              {cats?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Button type="button" variant="secondary" className="shrink-0 px-3" onClick={addCategory}>
              New
            </Button>
          </div>
        </Field>
        <Field label="Supplier">
          <Select value={form.supplierId} onChange={set("supplierId")}>
            <option value="">No supplier</option>
            {sups?.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Unit">
          <Input list="units" value={form.unit} onChange={set("unit")} />
          <datalist id="units">
            {UNITS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </Field>
        <Field label="Cost price (per unit)">
          <MoneyInput value={form.costPrice} onChange={set("costPrice")} />
        </Field>
        {here && (
          <Field label={`Reorder level · ${building.name}`}>
            <Input type="number" inputMode="decimal" step="any" min="0" value={form.reorderLevel} onChange={set("reorderLevel")} />
          </Field>
        )}
        {!item && here && (
          <Field label={`Opening quantity · ${building.name}`}>
            <Input type="number" inputMode="decimal" step="any" min="0" value={form.quantity} onChange={set("quantity")} />
          </Field>
        )}
        <Field label="Description / notes" className={DESC_SPAN[(here ? 1 : 0) + (!item && here ? 1 : 0)]}>
          <Input value={form.description} onChange={set("description")} />
        </Field>
        <div className="sm:col-span-2 lg:col-span-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[13px] font-medium text-gray-600">Pack sizes</span>
            {form.packs.length < 10 && (
              <Button type="button" variant="ghost" size="sm" className="-my-1 h-8" onClick={() => setForm((f) => ({ ...f, packs: [...f.packs, { name: "Pack", size: "" }] }))}>
                <Plus className="size-4" /> Add pack size
              </Button>
            )}
          </div>
          {form.packs.length === 0 ? (
            <p className="text-sm text-gray-400">Single {form.unit || "unit"}s only</p>
          ) : (
            <div className="grid gap-x-6 gap-y-2 lg:grid-cols-2">
              {form.packs.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    aria-label="Pack name"
                    placeholder="Pack or Case"
                    value={p.name}
                    onChange={(e) => setForm((f) => ({ ...f, packs: f.packs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) }))}
                  />
                  <span className="shrink-0 text-sm text-gray-500">of</span>
                  <Input
                    aria-label="Units in this pack"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder="24"
                    className="w-20 shrink-0"
                    value={p.size}
                    onChange={(e) => setForm((f) => ({ ...f, packs: f.packs.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)) }))}
                  />
                  <span className="w-12 shrink-0 truncate text-sm text-gray-500">{form.unit || "unit"}</span>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, packs: f.packs.filter((_, j) => j !== i) }))}
                    className="shrink-0 rounded p-2 text-gray-400 hover:text-red-600"
                    aria-label="Remove pack size"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}

type FormState = {
  name: string;
  sku: string;
  barcode: string;
  description: string;
  unit: string;
  categoryId: string;
  supplierId: string;
  costPrice: string;
  reorderLevel: string;
  quantity: string;
  packs: { name: string; size: string }[];
  /** Empty means every building. */
  buildingIds: string[];
};

function initial(item?: Item | null, preset?: ItemPreset | null): FormState {
  if (!item && preset) {
    return {
      ...initial(),
      name: preset.name ?? "",
      unit: preset.unit ?? "unit",
      supplierId: preset.supplierId ?? "",
      costPrice: preset.costPrice ? String(preset.costPrice) : "",
      packs: (preset.packs ?? []).map((p) => ({ name: p.name, size: String(p.size) })),
    };
  }
  return {
    name: item?.name ?? "",
    sku: item?.sku ?? "",
    barcode: item?.barcode ?? "",
    description: item?.description ?? "",
    unit: item?.unit ?? "unit",
    categoryId: item?.categoryId ?? "",
    supplierId: item?.supplierId ?? "",
    costPrice: item ? String(num(item.costPrice)) : "",
    reorderLevel: item ? String(num(item.reorderLevel)) : "",
    quantity: "",
    packs: (item?.packs ?? []).map((p) => ({ name: p.name, size: String(num(p.size)) })),
    buildingIds: item && item.allBuildings === false ? (item.buildings ?? []).map((b) => b.id) : [],
  };
}
