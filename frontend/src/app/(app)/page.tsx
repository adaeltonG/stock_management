"use client";

import Link from "next/link";
import useSWR from "swr";
import clsx from "clsx";
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, Camera, ClipboardCheck, ScanLine } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { dateTime, isoDate, money, movementLabel, num, qty } from "@/lib/format";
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
  const { can } = useAuth();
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
    { label: "Active items", value: data.itemCount.toLocaleString(), note: "in the catalogue", href: "/items" },
    { label: "Stock value", value: money(data.stockValue), note: "at cost price", href: can("MANAGER") ? "/reports" : undefined },
    { label: "Low stock", value: String(data.lowStockCount), note: "at or below reorder level", href: "/items?status=low", warn: data.lowStockCount > 0 },
    { label: "Out of stock", value: String(data.outOfStock), note: "nothing left", href: "/items?status=out", warn: data.outOfStock > 0 },
  ];

  const actions = [
    { href: "/take", label: "Take stock out", note: "Scan or search items", icon: ScanLine, min: "STAFF" as const },
    { href: "/stock-in/new", label: "Receive delivery", note: "Enter a delivery by hand", icon: ArrowDownToLine, min: "MANAGER" as const },
    { href: "/stock-in/scan", label: "Scan an invoice", note: "Photo to delivery draft", icon: Camera, min: "MANAGER" as const },
    { href: "/stock-take", label: "Stock take", note: "Count what's on the shelves", icon: ClipboardCheck, min: "STAFF" as const },
  ].filter((a) => can(a.min));

  const today = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={
          <>
            {today} · {data.movementsToday} movement{data.movementsToday === 1 ? "" : "s"} today
          </>
        }
      />

      <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {actions.map(({ href, label, note, icon: Icon }, i) => (
          <Link
            key={href}
            href={href}
            className={clsx(
              "group flex items-center gap-3.5 rounded-lg px-4 py-4 transition active:scale-[0.99]",
              i === 0
                ? "bg-brand-700 text-white hover:bg-brand-800"
                : "border border-gray-200 bg-white text-gray-900 hover:border-gray-300 hover:bg-gray-50",
            )}
          >
            <span
              className={clsx(
                "flex size-10 shrink-0 items-center justify-center rounded-md",
                i === 0 ? "bg-white/12 text-white" : "bg-brand-50 text-brand-700",
              )}
            >
              <Icon className="size-5" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold leading-tight">{label}</span>
              <span className={clsx("mt-0.5 block truncate text-[13px]", i === 0 ? "text-brand-100" : "text-gray-500")}>{note}</span>
            </span>
            <ArrowRight className={clsx("size-4 shrink-0 transition group-hover:translate-x-0.5", i === 0 ? "text-brand-200" : "text-gray-300")} />
          </Link>
        ))}
      </div>

      <Card className="mb-8 grid grid-cols-2 divide-gray-200 overflow-hidden max-lg:[&>*:nth-child(-n+2)]:border-b max-lg:[&>*:nth-child(odd)]:border-r lg:grid-cols-4 lg:divide-x">
        {tiles.map(({ label, value, note, href, warn }) => {
          const body = (
            <div className="h-full px-5 py-4">
              <p className="flex items-center gap-2 text-[13px] text-gray-500">
                {warn && <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />}
                {label}
              </p>
              <p className={clsx("mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.02em]", warn ? "text-amber-800" : "text-gray-900")}>{value}</p>
              <p className="mt-2 text-xs text-gray-400">{note}</p>
            </div>
          );
          return href ? (
            <Link key={label} href={href} className="border-gray-200 transition hover:bg-gray-50">
              {body}
            </Link>
          ) : (
            <div key={label} className="border-gray-200">
              {body}
            </div>
          );
        })}
      </Card>

      {(data.draftEntries > 0 || data.openTakes > 0) && can("MANAGER") && (
        <div className="-mt-4 mb-8 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {data.draftEntries > 0 && (
            <Link href="/stock-in" className="inline-flex items-center gap-2 font-medium text-amber-800 hover:underline">
              <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
              {data.draftEntries} delivery draft{data.draftEntries > 1 ? "s" : ""} waiting to be added to stock
            </Link>
          )}
          {data.openTakes > 0 && (
            <Link href="/stock-take" className="inline-flex items-center gap-2 font-medium text-sky-800 hover:underline">
              <span className="size-1.5 rounded-full bg-sky-600" aria-hidden />
              {data.openTakes} stock take{data.openTakes > 1 ? "s" : ""} in progress
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="text-[15px] font-semibold">Stock used per day</h2>
          <p className="mb-4 text-[13px] text-gray-500">Cost of stock taken out, last 30 days</p>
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
            <h2 className="text-[15px] font-semibold">Running low</h2>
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
                      {qty(i.quantity)}
                      <span className="text-gray-400"> / {qty(i.reorderLevel)}</span> <span className="font-sans text-gray-500">{i.unit}</span>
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
          <h2 className="text-[15px] font-semibold">Recent activity</h2>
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
                  <ArrowDownToLine className="size-4 shrink-0 text-brand-600" strokeWidth={1.75} />
                ) : (
                  <ArrowUpFromLine className="size-4 shrink-0 text-amber-600" strokeWidth={1.75} />
                )}
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{m.item?.name}</span>
                  <span className="text-gray-500"> · {m.user?.name ?? "system"}</span>
                </span>
                <span className={clsx("w-24 shrink-0 text-right tabular-nums", num(m.quantity) >= 0 ? "text-brand-700" : "text-gray-900")}>
                  {num(m.quantity) > 0 ? "+" : ""}
                  {qty(m.quantity)} <span className="font-sans text-gray-400">{m.item?.unit}</span>
                </span>
                <span className="hidden w-28 shrink-0 md:block">
                  <Badge color={m.type === "IN" ? "green" : m.type === "OUT" ? "amber" : "blue"}>{movementLabel[m.type]}</Badge>
                </span>
                <span className="hidden w-36 shrink-0 text-right text-xs text-gray-400 sm:block">{dateTime(m.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
