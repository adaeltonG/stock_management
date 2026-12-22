"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import useSWR from "swr";
import { Camera, Plus, Truck } from "lucide-react";
import { qs } from "@/lib/api";
import { date, money } from "@/lib/format";
import type { StockEntry } from "@/lib/types";
import { Badge, Button, Card, Empty, Loading, PageHeader, Pager, Select, Table } from "@/components/ui";
import { RequireRole } from "@/components/Shell";

export default function StockInPage() {
  return (
    <Suspense>
      <Deliveries />
    </Suspense>
  );
}

function Deliveries() {
  const router = useRouter();
  // From the router, not window.location: on an in-app navigation (e.g. after approving)
  // the address bar isn't updated yet when this first renders.
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [page, setPage] = useState(1);
  const { data } = useSWR<{ entries: StockEntry[]; total: number; page: number; pageSize: number }>(`/stock-entries${qs({ status, page })}`, {
    keepPreviousData: true,
  });

  return (
    <RequireRole min="MANAGER">
      <PageHeader
        title="Stock in"
        subtitle="Deliveries received from suppliers"
        actions={
          <>
            <Link href="/stock-in/scan">
              <Button variant="secondary" size="lg">
                <Camera className="size-5" /> Scan invoice
              </Button>
            </Link>
            <Link href="/stock-in/new">
              <Button size="lg">
                <Plus className="size-5" /> Enter manually
              </Button>
            </Link>
          </>
        }
      />
      <Card>
        <div className="border-b border-gray-100 p-4">
          <Select className="w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All deliveries</option>
            <option value="WAITING">Waiting for approval</option>
            <option value="DRAFT">Drafts (not yet in stock)</option>
            <option value="POSTED">Added to stock</option>
          </Select>
        </div>
        {!data ? (
          <Loading />
        ) : data.entries.length === 0 ? (
          <Empty icon={<Truck className="size-12" />} title="No deliveries yet">
            Scan an invoice photo or enter a delivery manually.
          </Empty>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Supplier</th>
                  <th className="hidden sm:table-cell">Invoice #</th>
                  <th className="hidden md:table-cell">Lines</th>
                  <th className="text-right">Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={e.id} onClick={() => router.push(`/stock-in/${e.id}`)} className="cursor-pointer hover:bg-brand-50/50">
                    <td className="whitespace-nowrap">{date(e.invoiceDate ?? e.createdAt)}</td>
                    <td>
                      <span className="font-medium">{e.supplier?.name ?? <span className="text-gray-400">—</span>}</span>
                      {e.submittedAt && e.createdBy && <span className="block text-xs text-gray-500">Sent by {e.createdBy.name}</span>}
                    </td>
                    <td className="hidden sm:table-cell">{e.invoiceNumber ?? "—"}</td>
                    <td className="hidden md:table-cell">
                      {e._count?.lines} {e.source === "INVOICE_SCAN" && <Badge color="blue">scanned</Badge>}
                    </td>
                    <td className="text-right tabular-nums">{money(e.total)}</td>
                    <td>
                      {e.status === "POSTED" ? (
                        <Badge color="green">In stock</Badge>
                      ) : e.submittedAt ? (
                        <Badge color="amber">Waiting for approval</Badge>
                      ) : (
                        <Badge color="gray">Draft</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </RequireRole>
  );
}
