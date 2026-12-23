"use client";

import { Fragment, useState } from "react";
import useSWR from "swr";
import { ChevronDown, ChevronRight, Download, Search, ShieldCheck } from "lucide-react";
import { qs } from "@/lib/api";
import { withBase } from "@/lib/base";
import { dateTime } from "@/lib/format";
import { Badge, Button, Card, Empty, Input, Loading, PageHeader, Pager, Select, Table, useDebounced } from "@/components/ui";
import { RequireRole } from "@/components/Shell";

type Entry = {
  id: string;
  createdAt: string;
  actorName: string | null;
  action: string;
  summary: string;
  details: { changes?: Record<string, { from: unknown; to: unknown }> } & Record<string, unknown> | null;
  ip: string | null;
};

const GROUPS: Record<string, string> = {
  auth: "Sign-ins",
  user: "Users",
  item: "Items",
  stock: "Stock adjustments",
  delivery: "Deliveries",
  stocktake: "Stock takes",
  import: "Imports",
  category: "Categories",
  supplier: "Suppliers",
  building: "Buildings",
};

const FIELD_NAMES: Record<string, string> = {
  costPrice: "Cost price",
  categoryId: "Category",
  supplierId: "Supplier",
  buildingId: "Building",
  reorderLevel: "Reorder level",
  allBuildings: "All buildings",
  sortOrder: "Order",
  contactName: "Contact",
};

function tone(action: string): "red" | "amber" | "green" | "gray" {
  if (action === "auth.locked") return "red";
  if (action === "auth.login_failed") return "amber";
  if (action === "auth.login") return "green";
  return "gray";
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "empty" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default function AuditPage() {
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [userId, setUserId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const q = useDebounced(search);
  const filters = { q, group, userId, from, to };
  const { data } = useSWR<{ entries: Entry[]; total: number; page: number; pageSize: number; users: { id: string; name: string }[] }>(
    `/audit${qs({ ...filters, page })}`,
    { keepPreviousData: true },
  );
  const reset = () => setPage(1);

  return (
    <RequireRole min="ADMIN">
      <PageHeader
        title="Audit log"
        actions={
          <a href={withBase(`/api/audit/export.csv${qs(filters)}`)}>
            <Button variant="outline">
              <Download className="size-4" /> Export CSV
            </Button>
          </a>
        }
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-gray-100 p-4">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            <Input className="pl-9" placeholder="Search what happened, a name or an IP address" value={search} onChange={(e) => { setSearch(e.target.value); reset(); }} />
          </div>
          <Select className="w-auto" value={group} onChange={(e) => { setGroup(e.target.value); reset(); }} aria-label="Type">
            <option value="">Everything</option>
            {Object.entries(GROUPS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select className="w-auto" value={userId} onChange={(e) => { setUserId(e.target.value); reset(); }} aria-label="Person">
            <option value="">Everyone</option>
            {data?.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
          <Input type="date" className="w-auto" value={from} onChange={(e) => { setFrom(e.target.value); reset(); }} aria-label="From date" />
          <Input type="date" className="w-auto" value={to} onChange={(e) => { setTo(e.target.value); reset(); }} aria-label="To date" />
        </div>

        {!data ? (
          <Loading />
        ) : data.entries.length === 0 ? (
          <Empty icon={<ShieldCheck className="size-12" />} title="Nothing recorded yet">
            Sign-ins and changes to users, items, prices and deliveries appear here.
          </Empty>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <th className="w-8" aria-label="Details" />
                  <th>When</th>
                  <th>Who</th>
                  <th>What happened</th>
                  <th className="hidden md:table-cell">Type</th>
                  <th className="hidden lg:table-cell">IP address</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => {
                  const changes = e.details?.changes ? Object.entries(e.details.changes) : [];
                  const expandable = changes.length > 0;
                  const isOpen = open === e.id;
                  return (
                    <Fragment key={e.id}>
                      <tr className={expandable ? "cursor-pointer" : undefined} onClick={() => expandable && setOpen(isOpen ? null : e.id)}>
                        <td className="pr-0 text-gray-400">
                          {expandable && (isOpen ? <ChevronDown className="size-4" aria-label="Hide details" /> : <ChevronRight className="size-4" aria-label="Show details" />)}
                        </td>
                        <td className="whitespace-nowrap text-gray-600">{dateTime(e.createdAt)}</td>
                        <td className="whitespace-nowrap font-medium text-gray-900">{e.actorName ?? "System"}</td>
                        <td className="min-w-72 text-gray-800">{e.summary}</td>
                        <td className="hidden md:table-cell">
                          <Badge color={tone(e.action)}>{GROUPS[e.action.split(".")[0]] ?? e.action}</Badge>
                        </td>
                        <td className="hidden whitespace-nowrap text-gray-500 tabular-nums lg:table-cell">{e.ip ?? "—"}</td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-gray-50/70">
                          <td />
                          <td colSpan={5}>
                            <dl className="grid gap-1.5 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                              {changes.map(([field, { from: was, to: now }]) => (
                                <Fragment key={field}>
                                  <dt className="font-medium text-gray-600">{FIELD_NAMES[field] ?? field.charAt(0).toUpperCase() + field.slice(1)}</dt>
                                  <dd className="text-gray-800">
                                    <span className="text-gray-500 line-through">{show(was)}</span> → {show(now)}
                                  </dd>
                                </Fragment>
                              ))}
                            </dl>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </RequireRole>
  );
}
