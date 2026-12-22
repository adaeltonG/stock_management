"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { Camera, ChevronRight, ImageUp, Loader2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date } from "@/lib/format";
import type { StockEntry } from "@/lib/types";
import { Button, Loading } from "@/components/ui";
import { EntryStatus } from "@/components/staff/EntryStatus";
import { useToast } from "@/components/toast";

export default function StaffInvoicesPage() {
  const router = useRouter();
  const toast = useToast();
  const { can } = useAuth();
  // Staff only ever get their own; managers using the app ask for theirs.
  const { data } = useSWR<{ entries: StockEntry[] }>(`/stock-entries?pageSize=20${can("MANAGER") ? "&mine=true" : ""}`);
  const [file, setFileState] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const setFile = (f: File | null) => {
    if (preview) URL.revokeObjectURL(preview);
    setFileState(f);
    setPreview(f ? URL.createObjectURL(f) : null);
  };

  async function upload() {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("image", file);
      const res = await api<{ entryId: string; linesFound: number; matched: number }>("/stock-entries/scan", { form });
      toast(
        res.linesFound ? `Found ${res.linesFound} line${res.linesFound === 1 ? "" : "s"}. Please check them.` : "Couldn't read item lines. You can add them by hand.",
        res.linesFound ? "success" : "error",
      );
      router.push(`/staff/invoice/${res.entryId}`);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Scan an invoice</h1>
      <p className="mt-1 text-sm text-gray-500">Photograph the delivery invoice, check the lines, and send it to your manager to approve.</p>

      <div className="mt-4">
        {!preview ? (
          <div className="grid grid-cols-2 gap-3">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl bg-brand-700 px-4 py-8 text-center font-semibold text-white active:bg-brand-800">
              <Camera className="size-9" />
              Take photo
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 bg-white px-4 py-8 text-center font-semibold text-gray-700 active:border-brand-500">
              <ImageUp className="size-9 text-gray-400" />
              Choose photo
              <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200 bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Invoice" className="mx-auto max-h-[50vh] rounded-lg" />
            {busy ? (
              <div className="flex flex-col items-center gap-1 py-5 text-center">
                <Loader2 className="size-7 animate-spin text-brand-700" />
                <p className="font-medium">Reading the invoice…</p>
                <p className="text-sm text-gray-500">This can take up to 30 seconds.</p>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="outline" size="lg" onClick={() => setFile(null)}>
                  Retake
                </Button>
                <Button size="lg" onClick={upload}>
                  Read invoice
                </Button>
              </div>
            )}
          </div>
        )}
        <p className="mt-3 text-sm text-gray-500">Lay it flat in good light and fill the frame. Printed invoices read best.</p>
      </div>

      <h2 className="mt-8 text-base font-semibold">Your invoices</h2>
      {!data ? (
        <Loading />
      ) : data.entries.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">Invoices you scan will show here.</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
          {data.entries.map((e) => (
            <li key={e.id}>
              <Link href={`/staff/invoice/${e.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-gray-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {e.supplier?.name ?? "Supplier not set"}
                    {e.invoiceNumber ? ` · ${e.invoiceNumber}` : ""}
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-sm text-gray-500">
                    {date(e.createdAt)} · {e._count?.lines ?? 0} line{e._count?.lines === 1 ? "" : "s"}
                  </span>
                </span>
                <EntryStatus entry={e} />
                <ChevronRight className="size-5 shrink-0 text-gray-300" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
