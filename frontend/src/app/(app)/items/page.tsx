"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { FileSpreadsheet, Loader2, Package, Plus, Printer, Search } from "lucide-react";
import { qs } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { money, num, qty } from "@/lib/format";
import type { Category, Item } from "@/lib/types";
import { Badge, Button, Card, Empty, Input, Loading, PageHeader, Pager, Select, Table, useDebounced } from "@/components/ui";
import { ItemForm } from "@/components/ItemForm";
import { ItemPhoto } from "@/components/ItemPhoto";
import { useKeyboardScanner } from "@/components/scanner";

export default function ItemsPage() {
  const router = useRouter();
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  // Allow links like /items?status=low from the dashboard.
  const [status, setStatus] = useState(() => new URLSearchParams(window.location.search).get("status") ?? "");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const debounced = useDebounced(search, 200);

  // A handheld scanner on this page jumps to the item.
  useKeyboardScanner((code) => setSearch(code));

  const { data, mutate, isValidating } = useSWR<{ items: Item[]; total: number; page: number; pageSize: number }>(
    `/items${qs({ q: debounced, categoryId, status, page, pageSize: 50 })}`,
    { keepPreviousData: true },
  );
  const { data: cats } = useSWR<{ categories: Category[] }>("/categories");

  return (
    <>
      <PageHeader
        title="Items"
        subtitle={data ? `${data.total} item${data.total === 1 ? "" : "s"}` : undefined}
        actions={
          can("MANAGER") && (
            <>
              <Link href="/items/labels">
                <Button variant="outline">
                  <Printer className="size-4" /> Labels
                </Button>
              </Link>
              <Link href="/items/import">
                <Button variant="outline">
                  <FileSpreadsheet className="size-4" /> Import
                </Button>
              </Link>
              <Button onClick={() => setAdding(true)}>
                <Plus className="size-4" /> Add item
              </Button>
            </>
          )
        }
      />

      <Card>
        <div className="flex flex-wrap gap-3 border-b border-gray-100 p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            {(search !== debounced || (isValidating && Boolean(search))) && (
              <Loader2 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-gray-400" aria-label="Searching" />
            )}
            <Input
              placeholder="Search name, SKU or barcode"
              className="pl-9 pr-9"
              value={search}
              data-scanner="true"
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select className="w-auto" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}>
            <option value="">All categories</option>
            <option value="none">No category</option>
            {cats?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select className="w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All stock levels</option>
            <option value="low">Low stock</option>
            <option value="out">Out of stock</option>
          </Select>
        </div>

        {!data ? (
          <Loading />
        ) : data.items.length === 0 ? (
          <Empty icon={<Package className="size-12" />} title="No items found">
            {can("MANAGER") && !debounced && !status && "Add your first item or import a spreadsheet."}
          </Empty>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="hidden md:table-cell">Category</th>
                  <th className="hidden sm:table-cell">Unit</th>
                  <th className="text-right">In stock</th>
                  <th className="hidden text-right sm:table-cell">Reorder at</th>
                  <th className="hidden text-right lg:table-cell">Cost</th>
                  <th className="hidden text-right lg:table-cell">Value</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((i) => {
                  const q = num(i.quantity);
                  const low = num(i.reorderLevel) > 0 && q <= num(i.reorderLevel);
                  return (
                    <tr key={i.id} onClick={() => router.push(`/items/${i.id}`)} className="cursor-pointer hover:bg-brand-50/50">
                      <td>
                        <div className="flex items-center gap-3">
                          <ItemPhoto item={i} className="size-10 shrink-0 rounded-md" />
                          <div className="min-w-0">
                            <div className="font-medium text-gray-900">{i.name}</div>
                            <div className="text-xs text-gray-500">
                              {i.sku}
                              {i.barcode ? ` · ${i.barcode}` : ""}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap text-gray-600 md:table-cell">{i.category?.name ?? "—"}</td>
                      <td className="hidden sm:table-cell">
                        <div className="text-gray-900">{i.unit}</div>
                        {(i.packs?.length ?? 0) > 0 && (
                          <div className="text-xs whitespace-nowrap text-gray-500">{i.packs!.map((p) => p.name).join(" · ")}</div>
                        )}
                      </td>
                      <td className="text-right">
                        <span className={`font-semibold tabular-nums ${q <= 0 ? "text-red-600" : low ? "text-amber-600" : "text-gray-900"}`}>
                          {qty(q)}
                        </span>
                        <span className="text-xs text-gray-500 sm:hidden"> {i.unit}</span>
                        {q <= 0 ? (
                          <div><Badge color="red">Out</Badge></div>
                        ) : low ? (
                          <div><Badge color="amber">Low</Badge></div>
                        ) : null}
                      </td>
                      <td className="hidden text-right tabular-nums text-gray-600 sm:table-cell">{num(i.reorderLevel) ? qty(i.reorderLevel) : "—"}</td>
                      <td className="hidden text-right tabular-nums text-gray-600 lg:table-cell">
                        {money(i.costPrice)}
                        <div className="text-xs whitespace-nowrap text-gray-400">per {i.unit}</div>
                      </td>
                      <td className="hidden text-right tabular-nums lg:table-cell">{money(q * num(i.costPrice))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>

      <ItemForm open={adding} onClose={() => setAdding(false)} onSaved={() => mutate()} />
    </>
  );
}
