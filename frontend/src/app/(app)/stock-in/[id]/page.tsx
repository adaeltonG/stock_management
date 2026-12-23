"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import useSWR from "swr";
import { ArrowLeft } from "lucide-react";
import { date, dateTime, lineAmount, money, num, packName } from "@/lib/format";
import type { StockEntry } from "@/lib/types";
import { Badge, Card, Loading, PageHeader, Table } from "@/components/ui";
import { EntryEditor, InvoicePanel, PhotoToggle, usePhotoFold } from "@/components/EntryEditor";
import { RequireRole } from "@/components/Shell";

type Suggestion = { id: string; name: string; sku: string; score: number };

export default function StockEntryPage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useSWR<{ entry: StockEntry; suggestions: Record<string, Suggestion[]> }>(`/stock-entries/${id}`, { revalidateOnFocus: false });

  return (
    <RequireRole min="MANAGER">
      <Link href="/stock-in" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-gray-500 hover:text-brand-700">
        <ArrowLeft className="size-4" /> Deliveries
      </Link>
      {!data ? (
        <Loading />
      ) : data.entry.status === "DRAFT" ? (
        <>
          <PageHeader
            title={data.entry.source === "INVOICE_SCAN" ? "Check scanned invoice" : "Draft delivery"}
            subtitle={data.entry.submittedAt ? `Sent by ${data.entry.createdBy?.name ?? "an employee"} · ${dateTime(data.entry.submittedAt)}` : undefined}
          />
          <EntryEditor key={data.entry.id} entry={data.entry} suggestions={data.suggestions} />
        </>
      ) : (
        <PostedEntry entry={data.entry} />
      )}
    </RequireRole>
  );
}

function PostedEntry({ entry }: { entry: StockEntry }) {
  const hasPhoto = Boolean(entry.hasImage || entry.ocrText);
  const photo = usePhotoFold(hasPhoto);
  return (
    <>
      <PageHeader
        title={`Delivery${entry.invoiceNumber ? ` ${entry.invoiceNumber}` : ""}`}
        subtitle={
          <>
            {entry.supplier?.name ?? "No supplier"} · {date(entry.invoiceDate ?? entry.createdAt)} · added to stock {dateTime(entry.postedAt)} by{" "}
            {entry.createdBy?.name ?? "—"}
          </>
        }
        actions={
          <>
            {hasPhoto && <PhotoToggle open={photo.open} onToggle={photo.toggle} />}
            <Badge color="green">In stock</Badge>
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className={photo.open ? "xl:col-span-2" : "xl:col-span-3"}>
          <Table>
            <thead>
              <tr>
                <th>Item</th>
                <th className="text-right">Received</th>
                <th className="text-right">Price</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {entry.lines?.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.item ? (
                      <Link href={`/items/${l.item.id}`} className="font-medium hover:text-brand-700">
                        {l.item.name}
                      </Link>
                    ) : (
                      l.description
                    )}
                    {l.description && l.item && l.description !== l.item.name && <div className="text-xs text-gray-400">{l.description}</div>}
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">{lineAmount(l)}</td>
                  <td className="text-right tabular-nums">
                    {money(l.unitCost)}
                    {num(l.packSize) > 1 && <div className="whitespace-nowrap text-xs text-gray-400">per {packName(l.packSize, l.item?.packs).toLowerCase()}</div>}
                  </td>
                  <td className="text-right tabular-nums">{money(num(l.quantity) * num(l.unitCost))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {entry.invoiceVat != null ? (
                <>
                  <tr className="border-t border-gray-200">
                    <td colSpan={3} className="px-4 pb-1 pt-3 text-right text-gray-600">
                      Before VAT
                    </td>
                    <td className="px-4 pb-1 pt-3 text-right tabular-nums">{money(entry.total)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3} className="px-4 py-1 text-right text-gray-600">
                      VAT
                    </td>
                    <td className="px-4 py-1 text-right tabular-nums">{money(entry.invoiceVat)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3} className="px-4 pb-3 pt-1 text-right font-semibold">
                      Total with VAT
                    </td>
                    <td className="px-4 pb-3 pt-1 text-right font-bold tabular-nums">{money(num(entry.total) + num(entry.invoiceVat))}</td>
                  </tr>
                </>
              ) : (
                <tr className="border-t border-gray-200">
                  <td colSpan={3} className="px-4 py-3 text-right font-semibold">
                    Total
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums">{money(entry.total)}</td>
                </tr>
              )}
            </tfoot>
          </Table>
          {entry.notes && <p className="whitespace-pre-line border-t border-gray-100 p-4 text-sm text-gray-600">{entry.notes}</p>}
        </Card>
        {/* Always on phones and tablets; on laptops and desktops only once "Invoice photo" is pressed. */}
        {hasPhoto && (
          <div className={photo.open ? undefined : "lg:hidden"}>
            <InvoicePanel entry={entry} />
          </div>
        )}
      </div>
    </>
  );
}
