"use client";

import { useState } from "react";
import useSWR from "swr";
import clsx from "clsx";
import { BarChart3, Download, FileDown, FileText, LineChart, Play } from "lucide-react";
import { errorMessage, qs, withBuilding } from "@/lib/api";
import { withBase } from "@/lib/base";
import { isoDate, money, qty } from "@/lib/format";
import type { Category, StockTake, Supplier } from "@/lib/types";
import { Button, Card, Field, Input, Loading, PageHeader, Select, Table } from "@/components/ui";
import { RequireRole } from "@/components/Shell";
import { InsightsView } from "@/components/InsightsView";

type Def = { key: string; title: string; description: string; params: string[] };
type Column = { key: string; label: string; format?: string; align?: "left" | "right" };
type Report = {
  title: string;
  subtitle: string;
  columns: Column[];
  rows: Record<string, string | number | null>[];
  summary: { label: string; value: string | number; format?: string }[];
};

const fmt = (v: unknown, f?: string) => {
  if (v === null || v === undefined || v === "") return "";
  if (f === "money") return money(v);
  if (f === "number") return qty(v);
  if (f === "date") return new Date(String(v)).toLocaleDateString();
  if (f === "datetime") return new Date(String(v)).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return String(v);
};

const PRESETS: [string, () => [string, string]][] = [
  ["Today", () => [isoDate(new Date()), isoDate(new Date())]],
  ["Last 7 days", () => [isoDate(new Date(Date.now() - 6 * 864e5)), isoDate(new Date())]],
  ["Last 30 days", () => [isoDate(new Date(Date.now() - 29 * 864e5)), isoDate(new Date())]],
  ["This month", () => { const d = new Date(); return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), isoDate(d)]; }],
  ["Last month", () => { const d = new Date(); return [isoDate(new Date(d.getFullYear(), d.getMonth() - 1, 1)), isoDate(new Date(d.getFullYear(), d.getMonth(), 0))]; }],
];

function DetailedReports() {
  const { data: defs } = useSWR<{ reports: Def[] }>("/reports");
  const { data: cats } = useSWR<{ categories: Category[] }>("/categories");
  const { data: sups } = useSWR<{ suppliers: Supplier[] }>("/suppliers");
  const { data: takes } = useSWR<{ stockTakes: StockTake[] }>("/stock-takes");
  const [key, setKey] = useState(() => new URLSearchParams(window.location.search).get("report") ?? "stock-on-hand");
  const [params, setParams] = useState<Record<string, string>>(() => {
    const [from, to] = PRESETS[2][1]();
    const stockTakeId = new URLSearchParams(window.location.search).get("stockTakeId") ?? "";
    return { from, to, stockTakeId };
  });

  const def = defs?.reports.find((r) => r.key === key);
  const query = () =>
    qs({
      from: def?.params.includes("dateRange") ? params.from : undefined,
      to: def?.params.includes("dateRange") ? params.to : undefined,
      categoryId: def?.params.includes("category") ? params.categoryId : undefined,
      supplierId: def?.params.includes("supplier") ? params.supplierId : undefined,
      type: def?.params.includes("movementType") ? params.type : undefined,
      stockTakeId: def?.params.includes("stockTake") ? params.stockTakeId : undefined,
    });

  // Re-runs automatically whenever the report or filters change.
  const { data: result, error: loadError, isValidating, mutate: run } = useSWR<{ report: Report }>(def ? `/reports/${key}${query()}` : null, {
    revalidateOnFocus: false,
  });
  const report = loadError ? null : (result?.report ?? null);
  const error = loadError ? errorMessage(loadError) : "";
  const busy = isValidating;

  const set = (k: string) => (e: { target: { value: string } }) => setParams((p) => ({ ...p, [k]: e.target.value }));
  const sep = query() ? "&" : "?";

  return (
    <>
      {!defs ? (
        <Loading />
      ) : (
        <div className="grid gap-6 lg:grid-cols-4">
          <div className="space-y-2">
            {defs.reports.map((r) => (
              <button
                key={r.key}
                onClick={() => setKey(r.key)}
                className={clsx(
                  "w-full rounded-xl border p-3 text-left transition",
                  key === r.key ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : "border-gray-200 bg-white hover:border-gray-300",
                )}
              >
                <span className="block font-semibold">{r.title}</span>
                <span className="text-xs text-gray-500">{r.description}</span>
              </button>
            ))}
          </div>

          <div className="space-y-4 lg:col-span-3">
            {def && (
              <Card className="p-4">
                <div className="flex flex-wrap items-end gap-3">
                  {def.params.includes("dateRange") && (
                    <>
                      <Field label="From">
                        <Input type="date" value={params.from ?? ""} onChange={set("from")} />
                      </Field>
                      <Field label="To">
                        <Input type="date" value={params.to ?? ""} onChange={set("to")} />
                      </Field>
                      <Field label="Quick range">
                        <Select
                          value=""
                          onChange={(e) => {
                            const p = PRESETS.find(([l]) => l === e.target.value);
                            if (p) {
                              const [from, to] = p[1]();
                              setParams((x) => ({ ...x, from, to }));
                            }
                          }}
                        >
                          <option value="">Choose…</option>
                          {PRESETS.map(([l]) => (
                            <option key={l}>{l}</option>
                          ))}
                        </Select>
                      </Field>
                    </>
                  )}
                  {def.params.includes("category") && (
                    <Field label="Category">
                      <Select value={params.categoryId ?? ""} onChange={set("categoryId")}>
                        <option value="">All</option>
                        {cats?.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {def.params.includes("supplier") && (
                    <Field label="Supplier">
                      <Select value={params.supplierId ?? ""} onChange={set("supplierId")}>
                        <option value="">All</option>
                        {sups?.suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {def.params.includes("movementType") && (
                    <Field label="Type">
                      <Select value={params.type ?? ""} onChange={set("type")}>
                        <option value="">All</option>
                        <option value="IN">Received</option>
                        <option value="OUT">Taken out</option>
                        <option value="ADJUSTMENT">Adjustments</option>
                        <option value="STOCKTAKE">Stock take</option>
                      </Select>
                    </Field>
                  )}
                  {def.params.includes("stockTake") && (
                    <Field label="Stock take">
                      <Select value={params.stockTakeId ?? ""} onChange={set("stockTakeId")}>
                        <option value="">Choose…</option>
                        {takes?.stockTakes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.status.replace("_", " ").toLowerCase()})
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <div className="ml-auto flex gap-2">
                    <Button variant="ghost" onClick={() => run()} loading={busy} aria-label="Refresh report">
                      <Play className="size-4" />
                    </Button>
                    <a href={withBuilding(withBase(`/api/reports/${key}${query()}${sep}format=csv`))}>
                      <Button variant="outline">
                        <Download className="size-4" /> CSV
                      </Button>
                    </a>
                    <a href={withBuilding(withBase(`/api/reports/${key}${query()}${sep}format=pdf`))}>
                      <Button>
                        <FileDown className="size-4" /> PDF
                      </Button>
                    </a>
                  </div>
                </div>
              </Card>
            )}

            {error ? (
              <Card className="p-8 text-center text-gray-600">{error}</Card>
            ) : !report ? (
              <Loading />
            ) : (
              <Card>
                <div className="border-b border-gray-100 p-5">
                  <h2 className="text-lg font-bold">{report.title}</h2>
                  <p className="text-sm text-gray-500">{report.subtitle}</p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    {report.summary.map((s) => (
                      <div key={s.label} className="rounded-lg bg-brand-50 px-4 py-2">
                        <p className="text-xs font-medium uppercase text-brand-800/70">{s.label}</p>
                        <p className="text-lg font-bold tabular-nums">{typeof s.value === "number" ? fmt(s.value, s.format ?? "number") : s.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
                {report.rows.length === 0 ? (
                  <div className="flex flex-col items-center py-14 text-gray-500">
                    <BarChart3 className="mb-2 size-10 text-gray-300" />
                    No data for these filters.
                  </div>
                ) : (
                  <Table className="max-h-[70vh] overflow-y-auto">
                    <thead className="sticky top-0">
                      <tr>
                        {report.columns.map((c) => (
                          <th key={c.key} className={c.align === "right" ? "text-right" : ""}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.rows.slice(0, 2000).map((r, i) => (
                        <tr key={i}>
                          {report.columns.map((c) => {
                            const v = r[c.key];
                            const neg = (c.format === "number" || c.format === "money") && Number(v) < 0;
                            return (
                              <td key={c.key} className={clsx(c.align === "right" && "text-right tabular-nums", neg && "text-red-600", "whitespace-nowrap")}>
                                {fmt(v, c.format)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
                {report.rows.length > 2000 && (
                  <p className="border-t border-gray-100 p-3 text-center text-sm text-gray-500">Showing the first 2,000 rows. Download the CSV for everything.</p>
                )}
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}

type Tab = "insights" | "detailed";

export default function ReportsPage() {
  // Links like /reports?report=usage open the detailed reports directly.
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(window.location.search).get("report") ? "detailed" : "insights"));

  return (
    <RequireRole min="MANAGER">
      <PageHeader
        flush
        title="Reports"
        subtitle={tab === "insights" ? "How your stock is used, at a glance." : "View on screen, or download as PDF or CSV (opens in Excel)."}
      />
      <div className="no-print mb-6 flex gap-1 border-b border-gray-200" role="tablist">
        {(
          [
            ["insights", "Insights", LineChart],
            ["detailed", "Detailed reports", FileText],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={clsx(
              "-mb-px inline-flex h-11 items-center gap-2 border-b-2 px-4 text-sm font-semibold transition",
              tab === key ? "border-brand-700 text-brand-800" : "border-transparent text-gray-500 hover:text-gray-800",
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>
      {tab === "insights" ? (
        <InsightsView
          onOpenReport={(key) => {
            // DetailedReports reads the report key from the URL when it mounts.
            window.history.replaceState(null, "", withBase(`/reports?report=${key}`));
            setTab("detailed");
          }}
        />
      ) : (
        <DetailedReports />
      )}
    </RequireRole>
  );
}
