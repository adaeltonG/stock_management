"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import useSWR from "swr";
import { Camera, ExternalLink, FileText, Plus, Search, Truck, X } from "lucide-react";
import { qs } from "@/lib/api";
import { withBase } from "@/lib/base";
import { date, isoDate, money } from "@/lib/format";
import type { StockEntry, Supplier } from "@/lib/types";
import { Badge, Button, Card, Empty, Input, Loading, Modal, PageHeader, Pager, Select, Table, useDebounced } from "@/components/ui";
import { RequireRole } from "@/components/Shell";

export default function StockInPage() {
  return (
    <Suspense>
      <Deliveries />
    </Suspense>
  );
}

const PERIODS: Record<string, string> = {
  "": "Any date",
  today: "Today",
  yesterday: "Yesterday",
  week: "Last 7 days",
  month: "This month",
  lastmonth: "Last month",
  "30": "Last 30 days",
  custom: "Choose dates…",
};

/** The from/to dates (yyyy-mm-dd) of a quick date choice. */
function periodRange(period: string): { from?: string; to?: string } {
  const now = new Date();
  const day = (offset: number) => isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  switch (period) {
    case "today":
      return { from: day(0), to: day(0) };
    case "yesterday":
      return { from: day(-1), to: day(-1) };
    case "week":
      return { from: day(-6), to: day(0) };
    case "30":
      return { from: day(-29), to: day(0) };
    case "month":
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: day(0) };
    case "lastmonth":
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth(), 0)) };
    default:
      return {};
  }
}

type Filters = { q: string; status: string; supplierId: string; source: string; period: string; from: string; to: string; page: number };

function Deliveries() {
  const router = useRouter();
  // From the router, not window.location: on an in-app navigation (e.g. after approving)
  // the address bar isn't updated yet when this first renders.
  const params = useSearchParams();
  const [f, setF] = useState<Filters>(() => ({
    q: params.get("q") ?? "",
    status: params.get("status") ?? "",
    supplierId: params.get("supplierId") ?? "",
    source: params.get("source") ?? "",
    period: params.get("period") ?? (params.get("from") || params.get("to") ? "custom" : ""),
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
    page: Number(params.get("page")) || 1,
  }));
  const [viewing, setViewing] = useState<StockEntry | null>(null);
  const search = useDebounced(f.q.trim(), 250);

  // Keep the filters in the address, so coming back from a delivery shows the same list.
  const update = (patch: Partial<Filters>) => {
    const next = { ...f, page: 1, ...patch };
    setF(next);
    const custom = next.period === "custom";
    router.replace(
      `/stock-in${qs({
        q: next.q.trim(),
        status: next.status,
        supplierId: next.supplierId,
        source: next.source,
        period: next.period === "custom" ? "" : next.period,
        from: custom ? next.from : "",
        to: custom ? next.to : "",
        page: next.page > 1 ? next.page : "",
      })}`,
      { scroll: false },
    );
  };

  const range = f.period === "custom" ? { from: f.from, to: f.to } : periodRange(f.period);
  const { data: sups } = useSWR<{ suppliers: Supplier[] }>("/suppliers");
  const { data, isValidating } = useSWR<{ entries: StockEntry[]; total: number; page: number; pageSize: number }>(
    `/stock-entries${qs({ q: search, status: f.status, supplierId: f.supplierId, source: f.source, from: range.from, to: range.to, page: f.page })}`,
    { keepPreviousData: true },
  );
  const filtered = Boolean(f.q.trim() || f.status || f.supplierId || f.source || f.period);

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
        <div className="space-y-3 border-b border-gray-100 p-4 short:space-y-2 short:p-3">
          <div className="space-y-3 short:space-y-2 xl:flex xl:items-center xl:gap-2 xl:space-y-0!">
            <div className="relative xl:min-w-0 xl:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
              <Input
                type="search"
                value={f.q}
                onChange={(e) => update({ q: e.target.value })}
                placeholder="Search invoice number, supplier or a product on the delivery"
                aria-label="Search deliveries"
                className="pl-9"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center xl:flex-nowrap">
              <Select className="sm:w-auto xl:w-44 xl:shrink-0" value={f.period} onChange={(e) => update({ period: e.target.value })} aria-label="Date it arrived">
                {Object.entries(PERIODS).map(([v, label]) => (
                  <option key={v} value={v}>
                    {v === "" ? "Any date" : label}
                  </option>
                ))}
              </Select>
              <Select className="sm:w-auto xl:w-44 xl:shrink-0" value={f.supplierId} onChange={(e) => update({ supplierId: e.target.value })} aria-label="Supplier">
                <option value="">All suppliers</option>
                {sups?.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Select className="sm:w-auto xl:w-44 xl:shrink-0" value={f.status} onChange={(e) => update({ status: e.target.value })} aria-label="Status">
                <option value="">Any status</option>
                <option value="WAITING">Waiting for approval</option>
                <option value="DRAFT">Drafts (not yet in stock)</option>
                <option value="POSTED">Added to stock</option>
              </Select>
              <Select className="sm:w-auto xl:w-44 xl:shrink-0" value={f.source} onChange={(e) => update({ source: e.target.value })} aria-label="How it was entered">
                <option value="">All entries</option>
                <option value="INVOICE_SCAN">Scanned invoices</option>
                <option value="MANUAL">Entered manually</option>
              </Select>
            </div>
          </div>
          {f.period === "custom" && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
              <span>Arrived between</span>
              <Input type="date" className="w-auto" value={f.from} max={f.to || undefined} onChange={(e) => update({ from: e.target.value })} aria-label="From date" />
              <span>and</span>
              <Input type="date" className="w-auto" value={f.to} min={f.from || undefined} onChange={(e) => update({ to: e.target.value })} aria-label="To date" />
            </div>
          )}
          {data && filtered && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-gray-500" aria-live="polite">
                {isValidating ? "Searching…" : `${data.total} ${data.total === 1 ? "delivery" : "deliveries"} found`}
              </p>
              <Button size="sm" variant="ghost" onClick={() => update({ q: "", status: "", supplierId: "", source: "", period: "", from: "", to: "" })}>
                <X className="size-4" /> Clear filters
              </Button>
            </div>
          )}
        </div>
        {!data ? (
          <Loading />
        ) : data.entries.length === 0 ? (
          filtered ? (
            <Empty icon={<Search className="size-12" />} title="No deliveries match">
              Try another search or clear the filters.
            </Empty>
          ) : (
            <Empty icon={<Truck className="size-12" />} title="No deliveries yet">
              Scan an invoice photo or enter a delivery manually.
            </Empty>
          )
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <th className="w-14">
                    <span className="sr-only">Invoice photo</span>
                  </th>
                  <th>Arrived</th>
                  <th>Supplier</th>
                  <th className="hidden sm:table-cell">Invoice #</th>
                  <th className="hidden md:table-cell">Lines</th>
                  <th className="text-right">Total</th>
                  <th className="hidden sm:table-cell">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={e.id} onClick={() => router.push(`/stock-in/${e.id}`)} className="cursor-pointer hover:bg-brand-50/50">
                    <td className="w-12 min-w-12 py-2">
                      {e.hasImage ? (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setViewing(e);
                          }}
                          className="block overflow-hidden rounded border border-gray-200 bg-white hover:border-brand-500 focus-visible:outline-2 focus-visible:outline-brand-600"
                          aria-label={`Open invoice photo${e.invoiceNumber ? ` ${e.invoiceNumber}` : ""}`}
                          title="Open invoice photo"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={withBase(`/api/stock-entries/${e.id}/image?size=thumb`)}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="h-12 w-9 max-w-none object-cover object-top short:h-10 short:w-[30px]"
                          />
                        </button>
                      ) : (
                        <span className="flex h-12 w-9 short:h-10 short:w-[30px] items-center justify-center rounded border border-dashed border-gray-200 text-gray-300" title="Entered manually, no photo">
                          <FileText className="size-4" />
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      {date(e.invoiceDate ?? e.createdAt)}
                      <span className="mt-1 block sm:hidden">
                        <StatusBadge entry={e} />
                      </span>
                    </td>
                    <td>
                      <span className="font-medium">{e.supplier?.name ?? <span className="text-gray-400">—</span>}</span>
                      {e.submittedAt && e.createdBy && <span className="block text-xs text-gray-500">Sent by {e.createdBy.name}</span>}
                    </td>
                    <td className="hidden sm:table-cell">{e.invoiceNumber ?? "—"}</td>
                    <td className="hidden md:table-cell">
                      {e._count?.lines} {e.source === "INVOICE_SCAN" && <Badge color="blue">scanned</Badge>}
                    </td>
                    <td className="text-right tabular-nums">{money(e.total)}</td>
                    <td className="hidden sm:table-cell">
                      <StatusBadge entry={e} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => update({ page })} />
          </>
        )}
      </Card>

      <Modal
        open={viewing !== null}
        onClose={() => setViewing(null)}
        wide
        title={
          viewing
            ? [viewing.supplier?.name ?? "Delivery", viewing.invoiceNumber && `invoice ${viewing.invoiceNumber}`, date(viewing.invoiceDate ?? viewing.createdAt)]
                .filter(Boolean)
                .join(" · ")
            : ""
        }
        footer={
          viewing && (
            <>
              <a href={withBase(`/api/stock-entries/${viewing.id}/image`)} target="_blank" rel="noreferrer">
                <Button variant="outline">
                  <ExternalLink className="size-4" /> Full size
                </Button>
              </a>
              <Link href={`/stock-in/${viewing.id}`}>
                <Button>Open delivery</Button>
              </Link>
            </>
          )
        }
      >
        {viewing && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={withBase(`/api/stock-entries/${viewing.id}/image`)} alt="Invoice photo" className="mx-auto max-h-[70vh] w-auto rounded border border-gray-200 object-contain" />
        )}
      </Modal>
    </RequireRole>
  );
}

function StatusBadge({ entry }: { entry: StockEntry }) {
  if (entry.status === "POSTED") return <Badge color="green">In stock</Badge>;
  return entry.submittedAt ? <Badge color="amber">Waiting for approval</Badge> : <Badge color="gray">Draft</Badge>;
}
