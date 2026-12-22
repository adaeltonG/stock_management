"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import type { Category, Supplier } from "@/lib/types";
import { Button, Card, Field, Input, Modal, PageHeader, Table, Textarea } from "@/components/ui";
import { RequireRole } from "@/components/Shell";
import { useToast } from "@/components/toast";
import { useDialog } from "@/components/dialog";

export default function SettingsPage() {
  return (
    <RequireRole min="MANAGER">
      <PageHeader title="Settings" subtitle="Categories and suppliers" />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Categories />
        </div>
        <div className="lg:col-span-3">
          <Suppliers />
        </div>
      </div>
    </RequireRole>
  );
}

function Categories() {
  const toast = useToast();
  const dialog = useDialog();
  const { data, mutate } = useSWR<{ categories: Category[] }>("/categories");
  const [name, setName] = useState("");

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/categories", { body: { name } });
      setName("");
      mutate();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }
  async function rename(c: Category) {
    const n = await dialog.prompt({ title: "Rename category", defaultValue: c.name, confirmLabel: "Rename" });
    if (!n || n === c.name) return;
    try {
      await api(`/categories/${c.id}`, { method: "PATCH", body: { name: n } });
      mutate();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }
  async function remove(c: Category) {
    if (!(await dialog.confirm({ title: `Delete "${c.name}"?`, message: "Its items will be left without a category.", confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/categories/${c.id}`, { method: "DELETE" });
      mutate();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  return (
    <Card>
      <h2 className="px-5 pt-5 font-semibold">Categories</h2>
      <form onSubmit={add} className="flex gap-2 p-5">
        <Input placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} required />
        <Button type="submit">
          <Plus className="size-4" /> Add
        </Button>
      </form>
      <ul className="divide-y divide-gray-100 border-t border-gray-100">
        {data?.categories.map((c) => (
          <li key={c.id} className="flex items-center gap-2 px-5 py-2.5">
            <span className="flex-1 font-medium">{c.name}</span>
            <span className="text-xs text-gray-400">{c._count?.items} items</span>
            <button onClick={() => rename(c)} className="p-2 text-gray-400 hover:text-brand-700" aria-label="Rename">
              <Pencil className="size-4" />
            </button>
            <button onClick={() => remove(c)} className="p-2 text-gray-400 hover:text-red-600" aria-label="Delete">
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Suppliers() {
  const toast = useToast();
  const dialog = useDialog();
  const { data, mutate } = useSWR<{ suppliers: Supplier[] }>("/suppliers");
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);

  async function remove(s: Supplier) {
    if (!(await dialog.confirm({ title: `Delete "${s.name}"?`, message: "This supplier will be removed from the list.", confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/suppliers/${s.id}`, { method: "DELETE" });
      mutate();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between p-5">
        <h2 className="font-semibold">Suppliers</h2>
        <Button size="sm" onClick={() => setEditing("new")}>
          <Plus className="size-4" /> Add supplier
        </Button>
      </div>
      <Table>
        <thead>
          <tr>
            <th>Name</th>
            <th className="hidden sm:table-cell">Contact</th>
            <th className="text-right">Items</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data?.suppliers.map((s) => (
            <tr key={s.id}>
              <td className="font-medium">{s.name}</td>
              <td className="hidden text-gray-600 sm:table-cell">
                {[s.contactName, s.phone, s.email].filter(Boolean).join(" · ") || "—"}
              </td>
              <td className="text-right">{s._count?.items}</td>
              <td className="whitespace-nowrap text-right">
                <button onClick={() => setEditing(s)} className="p-2 text-gray-400 hover:text-brand-700" aria-label="Edit">
                  <Pencil className="size-4" />
                </button>
                <button onClick={() => remove(s)} className="p-2 text-gray-400 hover:text-red-600" aria-label="Delete">
                  <Trash2 className="size-4" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <SupplierModal
        key={editing === "new" ? "new" : editing?.id ?? "none"}
        supplier={editing === "new" ? null : editing}
        open={editing !== null}
        onClose={() => setEditing(null)}
        onSaved={() => mutate()}
      />
    </Card>
  );
}

function SupplierModal({ supplier, open, onClose, onSaved }: { supplier: Supplier | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: supplier?.name ?? "",
    contactName: supplier?.contactName ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    notes: supplier?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (supplier) await api(`/suppliers/${supplier.id}`, { method: "PATCH", body: f });
      else await api("/suppliers", { body: f });
      onSaved();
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
      title={supplier ? "Edit supplier" : "Add supplier"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="supplier-form" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name *" className="sm:col-span-2">
          <Input required value={f.name} onChange={set("name")} />
        </Field>
        <Field label="Contact person">
          <Input value={f.contactName} onChange={set("contactName")} />
        </Field>
        <Field label="Phone">
          <Input value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="Email" className="sm:col-span-2">
          <Input type="email" value={f.email} onChange={set("email")} />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <Textarea rows={2} value={f.notes} onChange={set("notes")} />
        </Field>
      </form>
    </Modal>
  );
}
