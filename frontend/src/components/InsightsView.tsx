"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import clsx from "clsx";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, CalendarRange, Printer, Wallet } from "lucide-react";
import { qs } from "@/lib/api";
import { date, money, qty } from "@/lib/format";
import type { Category } from "@/lib/types";
import { Button, Loading, Select } from "./ui";
import { BLUE, BRAND, ChartCard, ColumnChart, DonutChart, Legend, RankedBars, StatTile } from "./charts";

type Analytics = {
  period: { start: string; months: number };
  kpis: { stockValue: number; usedTotal: number; receivedTotal: number; avgMonthlyUsed: number; lowStockCount: number };
  monthly: { month: string; used: number; received: number; partial: boolean }[];
  usageByCategory: { name: string; value: number }[];
  stockByCategory: { name: string; value: number }[];
  topItems: { id: string; name: string; unit: string; qty: number; cost: number; times: number; avgQtyPerMonth: number }[];
  weekday: { dow: number; value: number }[];
  slowMovers: { id: string; name: string; unit: string; quantity: number; value: number; lastUsed: string | null }[];
};

const PERIODS = [
  { months: 3, label: "3 months" },
  { months: 6, label: "6 months" },
  { months: 12, label: "12 months" },
];

const monthName = (key: string, style: "short" | "long" = "short") =>
  new Date(`${key}-15T12:00:00Z`).toLocaleDateString(undefined, { month: style, ...(style === "long" ? { year: "numeric" } : {}) });

// Monday first
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const dayName = (dow: number, style: "short" | "long") =>
  new Date(Date.UTC(2024, 0, 7 + dow)).toLocaleDateString(undefined, { weekday: style, timeZone: "UTC" });

/** onOpenReport switches the page to the detailed report with this key. */
export function InsightsView({ onOpenReport }: { onOpenReport: (key: string) => void }) {
  const [months, setMonths] = useState(6);
  const [categoryId, setCategoryId] = useState("");
  const { data: cats } = useSWR<{ categories: Category[] }>("/categories");
  const { data, isValidating } = useSWR<Analytics>(`/reports/analytics${qs({ months, categoryId })}`, { keepPreviousData: true, revalidateOnFocus: false });

  const m = (v: number) => money(v);

  return (
    <div>
      {/* One filter row for every chart below */}
      <div className="no-print mb-6 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-gray-200" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.months}
              onClick={() => setMonths(p.months)}
              className={clsx(
                "h-9 rounded-lg px-4 text-sm font-semibold transition",
                months === p.months ? "bg-brand-700 text-white shadow-sm" : "text-gray-600 hover:bg-gray-50",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <Select className="h-11 w-auto" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {cats?.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Button variant="outline" className="ml-auto" onClick={() => window.print()}>
          <Printer className="size-4" /> Print / save as PDF
        </Button>
      </div>

      {!data ? (
        <Loading />
      ) : (
        <div className={clsx("space-y-6 transition-opacity", isValidating && "opacity-60")}>
          <p className="hidden text-sm text-gray-500 print:block">
            {monthName(data.monthly[0].month, "long")} to {monthName(data.monthly[data.monthly.length - 1].month, "long")}
            {categoryId && cats ? ` · ${cats.categories.find((c) => c.id === categoryId)?.name}` : ""}
          </p>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <StatTile label="Stock value now" value={m(data.kpis.stockValue)} icon={<Wallet className="size-5" />} />
            <StatTile
              label="Average used per month"
              value={m(data.kpis.avgMonthlyUsed)}
              hint="Cost of stock taken out, full months"
              icon={<CalendarRange className="size-5" />}
            />
            <StatTile label={`Used, last ${months} months`} value={m(data.kpis.usedTotal)} icon={<ArrowUpFromLine className="size-5" />} />
            <StatTile label={`Received, last ${months} months`} value={m(data.kpis.receivedTotal)} icon={<ArrowDownToLine className="size-5" />} />
            <StatTile
              label="Items to reorder"
              value={String(data.kpis.lowStockCount)}
              hint={<Link href="/items?status=low" className="text-brand-700 hover:underline">View low stock</Link>}
              icon={<AlertTriangle className="size-5" />}
              tone={data.kpis.lowStockCount ? "warn" : "default"}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <ChartCard
              className="xl:col-span-2"
              title="Monthly usage"
              subtitle="Cost of stock taken out each month. The current month is shown lighter while it's still running."
            >
              <Legend
                items={[
                  { name: "Used", color: BRAND },
                  { name: "Average per full month", color: "", dashed: true },
                ]}
              />
              <ColumnChart
                label="Cost of stock used per month"
                categories={data.monthly.map((x) => monthName(x.month))}
                tooltipTitles={data.monthly.map((x) => `${monthName(x.month, "long")}${x.partial ? " (so far)" : ""}`)}
                series={[{ name: "Used", color: BRAND, values: data.monthly.map((x) => x.used) }]}
                reference={{ label: "Average", value: data.kpis.avgMonthlyUsed }}
                faded={data.monthly.flatMap((x, i) => (x.partial ? [i] : []))}
                format={m}
              />
            </ChartCard>

            <ChartCard title="Where the money goes" subtitle="Usage cost by category">
              <DonutChart label="Usage cost by category" data={data.usageByCategory} format={m} centerLabel="Total used" />
            </ChartCard>
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <ChartCard
              className="xl:col-span-2"
              title="Most consumed items"
              subtitle={`Top 10 by cost, last ${months} months`}
              action={
                <button onClick={() => onOpenReport("usage")} className="no-print shrink-0 text-sm font-medium text-brand-700 hover:underline">
                  Full usage report
                </button>
              }
            >
              <RankedBars
                format={m}
                rows={data.topItems.map((t) => ({
                  key: t.id,
                  label: t.name,
                  value: t.cost,
                  href: `/items/${t.id}`,
                  detail: `${qty(t.qty)} ${t.unit} · avg ${qty(t.avgQtyPerMonth)} ${t.unit}/month`,
                }))}
              />
            </ChartCard>

            <ChartCard title="Stock value by category" subtitle="What's on the shelves right now">
              <DonutChart label="Current stock value by category" data={data.stockByCategory} format={m} centerLabel="Stock value" />
            </ChartCard>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <ChartCard title="Received vs used" subtitle="Cost of deliveries against cost of stock taken out, per month">
              <Legend
                items={[
                  { name: "Received", color: BLUE },
                  { name: "Used", color: BRAND },
                ]}
              />
              <ColumnChart
                label="Received and used per month"
                categories={data.monthly.map((x) => monthName(x.month))}
                tooltipTitles={data.monthly.map((x) => `${monthName(x.month, "long")}${x.partial ? " (so far)" : ""}`)}
                series={[
                  { name: "Received", color: BLUE, values: data.monthly.map((x) => x.received) },
                  { name: "Used", color: BRAND, values: data.monthly.map((x) => x.used) },
                ]}
                faded={data.monthly.flatMap((x, i) => (x.partial ? [i] : []))}
                format={m}
                height={220}
              />
            </ChartCard>

            <ChartCard title="Busiest days" subtitle={`Usage cost by day of the week, last ${months} months`}>
              <ColumnChart
                label="Usage cost by day of week"
                categories={WEEKDAYS.map((d) => dayName(d, "short"))}
                tooltipTitles={WEEKDAYS.map((d) => dayName(d, "long"))}
                series={[{ name: "Used", color: BRAND, values: WEEKDAYS.map((d) => data.weekday.find((w) => w.dow === d)?.value ?? 0) }]}
                format={m}
                height={220}
              />
            </ChartCard>
          </div>

          <ChartCard
            title="Money sitting on the shelves"
            subtitle={`Items in stock that nobody used in the last ${months} months, by value`}
          >
            {data.slowMovers.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">Every item in stock was used in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                      <th className="py-2 pr-4 font-semibold">Item</th>
                      <th className="py-2 pr-4 text-right font-semibold">In stock</th>
                      <th className="py-2 pr-4 text-right font-semibold">Value</th>
                      <th className="py-2 text-right font-semibold">Last used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.slowMovers.map((s) => (
                      <tr key={s.id} className="border-b border-gray-100 last:border-0">
                        <td className="py-2.5 pr-4">
                          <Link href={`/items/${s.id}`} className="font-medium hover:text-brand-700">
                            {s.name}
                          </Link>
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          {qty(s.quantity)} {s.unit}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-semibold tabular-nums">{m(s.value)}</td>
                        <td className="py-2.5 text-right text-gray-500">{s.lastUsed ? date(s.lastUsed) : "Never"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </ChartCard>
        </div>
      )}
    </div>
  );
}
