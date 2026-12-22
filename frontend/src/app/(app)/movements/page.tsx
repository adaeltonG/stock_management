"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { History, Search } from "lucide-react";
import { qs } from "@/lib/api";
import { dateTime, movementLabel, num, qty } from "@/lib/format";
import type { Movement } from "@/lib/types";
import { Badge, Card, Empty, Input, Loading, PageHeader, Pager, Select, Table, useDebounced } from "@/components/ui";
import { RequireRole } from "@/components/Shell";

export default function MovementsPage() {
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(search);
  const { data } = useSWR<{ movements: Movement[]; total: number; page: number; pageSize: number }>(
    `/movements${qs({ type, from, to, q, page })}`,
    { keepPreviousData: true },
  );
  const reset = () => setPage(1);

  return (
    <RequireRole min="MANAGER">
      <PageHeader title="Movements" />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-gray-100 p-4">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            <Input className="pl-9" placeholder="Item, reason or reference" value={search} onChange={(e) => { setSearch(e.target.value); reset(); }} />
          </div>
          <Select className="w-auto" value={type} onChange={(e) => { setType(e.target.value); reset(); }}>
            <option value="">All types</option>
            {Object.entries(movementLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Input type="date" className="w-auto" value={from} onChange={(e) => { setFrom(e.target.value); reset(); }} aria-label="From date" />
          <Input type="date" className="w-auto" value={to} onChange={(e) => { setTo(e.target.value); reset(); }} aria-label="To date" />
        </div>
        {!data ? (
          <Loading />
        ) : data.movements.length === 0 ? (
          <Empty icon={<History className="size-12" />} title="No movements found" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Item</th>
                  <th>Type</th>
                  <th className="text-right">Change</th>
                  <th className="hidden text-right sm:table-cell">Balance</th>
                  <th className="hidden sm:table-cell">Unit</th>
                  <th className="hidden md:table-cell lg:hidden xl:table-cell">By</th>
                  <th className="hidden xl:table-cell">Reason / reference</th>
                </tr>
              </thead>
              <tbody>
                {data.movements.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap text-gray-600">{dateTime(m.createdAt)}</td>
                    <td className="min-w-60">
                      <Link href={`/items/${m.itemId}`} className="font-medium hover:text-brand-700">
                        {m.item?.name}
                      </Link>
                      <div className="text-xs text-gray-400">{m.item?.sku}</div>
                    </td>
                    <td>
                      <Badge color={m.type === "IN" ? "green" : m.type === "OUT" ? "amber" : "blue"}>{movementLabel[m.type]}</Badge>
                    </td>
                    <td className={`whitespace-nowrap text-right font-semibold tabular-nums ${num(m.quantity) < 0 ? "text-red-600" : "text-brand-700"}`}>
                      {num(m.quantity) > 0 ? "+" : ""}
                      {qty(m.quantity)}
                      <span className="text-xs font-normal text-gray-400 sm:hidden"> {m.item?.unit}</span>
                    </td>
                    <td className="hidden text-right tabular-nums sm:table-cell">{qty(m.quantityAfter)}</td>
                    <td className="hidden whitespace-nowrap sm:table-cell">
                      <div className="text-gray-900">{m.item?.unit}</div>
                      {(m.item?.packs?.length ?? 0) > 0 && (
                        <div className="text-xs whitespace-nowrap text-gray-500">{m.item!.packs!.map((p) => p.name).join(" · ")}</div>
                      )}
                    </td>
                    <td className="hidden whitespace-nowrap text-gray-600 md:table-cell lg:hidden xl:table-cell">{m.user?.name ?? "—"}</td>
                    <td className="hidden text-gray-600 xl:table-cell">{[m.reason, m.reference].filter(Boolean).join(" · ")}</td>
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
