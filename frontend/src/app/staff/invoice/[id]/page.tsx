"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { date, dateTime, qty } from "@/lib/format";
import type { StockEntry } from "@/lib/types";
import { Loading } from "@/components/ui";
import { EntryEditor, InvoicePanel } from "@/components/EntryEditor";
import { EntryStatus } from "@/components/staff/EntryStatus";

type Suggestion = { id: string; name: string; sku: string; score: number };

export default function StaffInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { data, error } = useSWR<{ entry: StockEntry; suggestions: Record<string, Suggestion[]> }>(`/stock-entries/${id}`, { revalidateOnFocus: false });

  const back = (
    <Link href="/staff/invoice" className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-gray-500">
      <ArrowLeft className="size-4" /> Invoices
    </Link>
  );
  if (error) return <>{back}<p className="py-10 text-center text-gray-500">This invoice could not be opened.</p></>;
  if (!data) return <>{back}<Loading /></>;

  const { entry } = data;
  // Only the person who scanned it can change it, and only until it is sent.
  const editable = entry.status === "DRAFT" && !entry.submittedAt && entry.createdBy?.id === user?.id;

  return (
    <>
      {back}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold tracking-tight">{editable ? "Check the invoice" : `Invoice${entry.invoiceNumber ? ` ${entry.invoiceNumber}` : ""}`}</h1>
        <EntryStatus entry={entry} />
      </div>
      {editable ? (
        <>
          <p className="mb-4 text-sm text-gray-500">Fix anything read wrongly and pick the stock item for each line. Your manager adds it to stock.</p>
          <EntryEditor key={entry.id} entry={entry} suggestions={data.suggestions} mode="staff" />
        </>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            {entry.supplier?.name ?? "Supplier not set"} · {date(entry.invoiceDate ?? entry.createdAt)}
            {entry.status === "POSTED"
              ? ` · added to stock ${dateTime(entry.postedAt)}`
              : entry.submittedAt
                ? ` · sent ${dateTime(entry.submittedAt)}`
                : ""}
          </p>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
            {entry.lines?.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{l.item?.name ?? l.description ?? "—"}</span>
                  {l.item && l.description && l.description !== l.item.name && <span className="block truncate text-xs text-gray-500">{l.description}</span>}
                </span>
                <span className="shrink-0 tabular-nums">
                  {qty(l.quantity)} {l.item?.unit}
                </span>
              </li>
            ))}
          </ul>
          <InvoicePanel entry={entry} />
        </div>
      )}
    </>
  );
}
