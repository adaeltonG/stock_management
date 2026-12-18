"use client";

import Link from "next/link";
import useSWR from "swr";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Camera, ClipboardCheck, Package, PackageX, ScanLine, Wallet } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { date, dateTime, isoDate, money, movementLabel, num, qty } from "@/lib/format";
import type { Movement } from "@/lib/types";
import { Badge, Card, Loading, PageHeader } from "@/components/ui";
import { BarChart } from "@/components/BarChart";

type Dashboard = {
  itemCount: number;
  stockValue: number;
  lowStockCount: number;
  outOfStock: number;
  movementsToday: number;
  draftEntries: number;
  openTakes: number;
  lowStock: { id: string; name: string; sku: string; unit: string; quantity: string; reorderLevel: string }[];
  recent: Movement[];
  daily: { day: string; out: number; in: number }[];
};

export default function DashboardPage() {
  const { user, can } = useAuth();
  const { data } = useSWR<Dashboard>("/dashboard", { refreshInterval: 60_000 });

  if (!data) return <Loading />;

  // Fill in missing days so the chart has an even 30-day axis.
  const byDay = new Map(data.daily.map((d) => [d.day, d]));
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 29 + i);
    const key = isoDate(d);
    return { key, d, out: byDay.get(key)?.out ?? 0 };
  });

  const tiles = [
    { label: "Active items", value: data.itemCount.toLocaleString(), icon: Package, href: "/items" },
    { label: "Stock value", value: money(data.stockValue), icon: Wallet, href: can("MANAGER") ? "/reports" : undefined },
    { label: "Low stock", value: data.lowStockCount, icon: AlertTriangle, href: "/items?status=low", warn: data.lowStockCount > 0 },
    { label: "Out of stock", value: data.outOfStock, icon: PackageX, href: "/items?status=out", warn: data.outOfStock > 0 },
  ];

  const actions = [
    { href: "/take", label: "Take stock out", icon: ScanLine, min: "STAFF" as const },
    { href: "/stock-in/new", label: "Receive delivery", icon: ArrowDownToLine, min: "MANAGER" as const },
    { href: "/stock-in/scan", label: "Scan an invoice", icon: Camera, min: "MANAGER" as const },
    { href: "/stock-take", label: "Stock take", icon: ClipboardCheck, min: "STAFF" as const },
  ].filter((a) => can(a.min));

  return (
    <>
      <PageHeader title={`Hello, ${user?.name.split(" ")[0]}`} subtitle={date(new Date())} />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {actions.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex flex-col items-center justify-center gap-2 rounded-xl bg-brand-700 px-3 py-5 text-center font-semibold text-white shadow-sm transition hover:bg-brand-800 active:scale-[0.98]"
          >
            <Icon className="size-7" />
            {label}
          </Link>
        ))}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(({ label, value, icon: Icon, href, warn }) => {
          const body = (
            <Card className="h-full p-4 transition hover:border-brand-300">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-gray-500">{label}</span>
                <Icon className={`size-5 ${warn ? "text-amber-500" : "text-brand-600"}`} />
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums">{value}</p>
            </Card>
          );
          return href ? (
            <Link key={label} href={href}>
              {body}
            </Link>
          ) : (
            <div key={label}>{body}</div>
          );
        })}
      </div>

      {(data.draftEntries > 0 || data.openTakes > 0) && can("MANAGER") && (
        <div className="mb-6 flex flex-wrap gap-3">
          {data.draftEntries > 0 && (
            <Link href="/stock-in" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800">
              {data.draftEntries} delivery draft{data.draftEntries > 1 ? "s" : ""} waiting to be added to stock →
            </Link>
          )}
          {data.openTakes > 0 && (
            <Link href="/stock-take" className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-medium text-sky-800">
              {data.openTakes} stock take{data.openTakes > 1 ? "s" : ""} in progress →
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="font-semibold">Stock used per day (cost)</h2>
          <p className="mb-4 text-sm text-gray-500">Last 30 days</p>
          <BarChart
            label="Cost of stock taken out per day, last 30 days"
            data={days.map((d) => ({
              label: d.d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
              tooltipLabel: d.d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }),
              value: d.out,
            }))}
            format={(v) => money(v)}
          />
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Low stock</h2>
            <Link href="/items?status=low" className="text-sm font-medium text-brand-700 hover:underline">
              View all
            </Link>
          </div>
          {data.lowStock.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-500">Everything is above its reorder level.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {data.lowStock.map((i) => (
                <li key={i.id}>
                  <Link href={`/items/${i.id}`} className="flex items-center justify-between py-2.5 hover:text-brand-700">
                    <span className="truncate pr-2 text-sm font-medium">{i.name}</span>
                    <span className={`shrink-0 text-sm tabular-nums ${num(i.quantity) <= 0 ? "font-semibold text-red-600" : "text-amber-700"}`}>
                      {qty(i.quantity)} / {qty(i.reorderLevel)} {i.unit}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Recent activity</h2>
          {can("MANAGER") && (
            <Link href="/movements" className="text-sm font-medium text-brand-700 hover:underline">
              All movements
            </Link>
          )}
        </div>
        {data.recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">No stock movements yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {data.recent.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2.5 text-sm">
                {num(m.quantity) >= 0 ? (
                  <ArrowDownToLine className="size-4 shrink-0 text-brand-600" />
                ) : (
                  <ArrowUpFromLine className="size-4 shrink-0 text-amber-600" />
                )}
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{m.item?.name}</span>{" "}
                  <span className="text-gray-500">
                    {num(m.quantity) > 0 ? "+" : ""}
                    {qty(m.quantity)} {m.item?.unit} · {m.user?.name ?? "system"}
                  </span>
                </span>
                <Badge color={m.type === "IN" ? "green" : m.type === "OUT" ? "amber" : "blue"}>{movementLabel[m.type]}</Badge>
                <span className="hidden shrink-0 text-xs text-gray-400 sm:block">{dateTime(m.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
