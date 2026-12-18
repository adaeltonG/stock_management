"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Camera, ImageUp, Loader2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { Button, Card, PageHeader } from "@/components/ui";
import { RequireRole } from "@/components/Shell";
import { useToast } from "@/components/toast";

export default function ScanInvoicePage() {
  const router = useRouter();
  const toast = useToast();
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
        res.linesFound
          ? `Found ${res.linesFound} line${res.linesFound === 1 ? "" : "s"}, ${res.matched} matched to stock items. Please check them.`
          : "Couldn't find item lines on that photo. You can add them by hand.",
        res.linesFound ? "success" : "error",
      );
      router.push(`/stock-in/${res.entryId}`);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(false);
    }
  }

  return (
    <RequireRole min="MANAGER">
      <Link href="/stock-in" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-brand-700">
        <ArrowLeft className="size-4" /> Stock in
      </Link>
      <PageHeader title="Scan an invoice" subtitle="Take a clear photo of the invoice. We'll read the items and you can check them before anything changes." />

      <Card className="mx-auto max-w-2xl p-6">
        {!preview ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer flex-col items-center gap-3 rounded-xl bg-brand-700 px-6 py-10 text-center font-semibold text-white hover:bg-brand-800">
              <Camera className="size-10" />
              Take photo
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <label className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed border-gray-300 px-6 py-10 text-center font-semibold text-gray-700 hover:border-brand-500">
              <ImageUp className="size-10 text-gray-400" />
              Choose existing photo
              <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Invoice preview" className="mx-auto max-h-[60vh] rounded-lg border border-gray-200" />
            {busy ? (
              <div className="mt-6 flex flex-col items-center gap-2 text-center text-gray-600">
                <Loader2 className="size-8 animate-spin text-brand-700" />
                <p className="font-medium">Reading the invoice…</p>
                <p className="text-sm text-gray-500">This usually takes 10–30 seconds (longer the very first time).</p>
              </div>
            ) : (
              <div className="mt-6 flex justify-center gap-3">
                <Button variant="outline" size="lg" onClick={() => setFile(null)}>
                  Retake
                </Button>
                <Button size="lg" onClick={upload}>
                  Read invoice
                </Button>
              </div>
            )}
          </>
        )}
        <ul className="mt-6 list-inside list-disc space-y-1 text-sm text-gray-500">
          <li>Lay the invoice flat in good light, and fill the frame with it.</li>
          <li>Printed invoices work best; handwriting is rarely readable.</li>
          <li>Items seen on earlier invoices are matched automatically next time.</li>
        </ul>
      </Card>
    </RequireRole>
  );
}
