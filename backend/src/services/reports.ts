import { prisma, Prisma } from "../db.js";
import { badRequest, notFound } from "../lib/http.js";
import { round2, round3, shownIn } from "../lib/stock.js";

export type ColumnFormat = "text" | "number" | "money" | "date" | "datetime";

export interface ReportColumn {
  key: string;
  label: string;
  format?: ColumnFormat;
  align?: "left" | "right";
  width?: number; // relative width for PDF
}

export interface Report {
  key: string;
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: Record<string, string | number | null>[];
  summary: { label: string; value: string | number; format?: ColumnFormat }[];
  landscape?: boolean;
}

export interface ReportParams {
  building: { id: string; name: string };
  from?: Date;
  to?: Date;
  categoryId?: string;
  supplierId?: string;
  type?: string;
  stockTakeId?: string;
}

export interface ReportDefinition {
  key: string;
  title: string;
  description: string;
  params: ("dateRange" | "category" | "supplier" | "movementType" | "stockTake")[];
  build: (p: ReportParams) => Promise<Report>;
}

const n = (d: Prisma.Decimal | number | null | undefined) => (d === null || d === undefined ? 0 : Number(d));
const fmtDate = (d?: Date) => (d ? d.toISOString().slice(0, 10) : "");

function rangeLabel(p: ReportParams) {
  if (p.from && p.to) return `${fmtDate(p.from)} to ${fmtDate(p.to)}`;
  if (p.from) return `From ${fmtDate(p.from)}`;
  if (p.to) return `Up to ${fmtDate(p.to)}`;
  return "All dates";
}

function defaultRange(p: ReportParams): ReportParams {
  // Default to the last 30 days for period reports.
  if (p.from || p.to) return p;
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 30);
  from.setHours(0, 0, 0, 0);
  return { ...p, from, to };
}

async function filterLabel(p: ReportParams) {
  const parts: string[] = [p.building.name];
  if (p.categoryId) {
    const c = await prisma.category.findUnique({ where: { id: p.categoryId } });
    parts.push(`Category: ${c?.name ?? "?"}`);
  }
  if (p.supplierId) {
    const s = await prisma.supplier.findUnique({ where: { id: p.supplierId } });
    parts.push(`Supplier: ${s?.name ?? "?"}`);
  }
  return parts.join(" · ");
}

const itemFilter = (p: ReportParams): Prisma.ItemWhereInput => ({
  ...(p.categoryId ? { categoryId: p.categoryId } : {}),
  ...(p.supplierId ? { supplierId: p.supplierId } : {}),
});

export const REPORTS: ReportDefinition[] = [
  {
    key: "stock-on-hand",
    title: "Stock on Hand & Valuation",
    description: "Current quantity and value of every item.",
    params: ["category", "supplier"],
    async build(p) {
      const stocks = await prisma.itemStock.findMany({
        where: { ...shownIn(p.building.id), AND: [{ item: { active: true, ...itemFilter(p) } }] },
        include: { item: { include: { category: true, supplier: true } } },
        orderBy: [{ item: { category: { name: "asc" } } }, { item: { name: "asc" } }],
      });
      const items = stocks.map((st) => ({ ...st.item, quantity: st.quantity, reorderLevel: st.reorderLevel }));
      const rows = items.map((i) => ({
        sku: i.sku,
        name: i.name,
        category: i.category?.name ?? "",
        supplier: i.supplier?.name ?? "",
        unit: i.unit,
        quantity: n(i.quantity),
        costPrice: n(i.costPrice),
        value: round2(n(i.quantity) * n(i.costPrice)),
      }));
      const filters = await filterLabel(p);
      return {
        key: this.key,
        title: this.title,
        subtitle: `${filters} · As at ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
        landscape: true,
        columns: [
          { key: "sku", label: "SKU", width: 1.2 },
          { key: "name", label: "Item", width: 3 },
          { key: "category", label: "Category", width: 1.5 },
          { key: "supplier", label: "Supplier", width: 1.6 },
          { key: "unit", label: "Unit", width: 0.8 },
          { key: "quantity", label: "Qty", format: "number", align: "right", width: 0.9 },
          { key: "costPrice", label: "Unit Cost", format: "money", align: "right", width: 1 },
          { key: "value", label: "Value", format: "money", align: "right", width: 1.1 },
        ],
        rows,
        summary: [
          { label: "Items", value: rows.length },
          { label: "Total stock value", value: round2(rows.reduce((s, r) => s + r.value, 0)), format: "money" },
        ],
      };
    },
  },
  {
    key: "low-stock",
    title: "Low Stock / Reorder",
    description: "Items at or below their reorder level.",
    params: ["category", "supplier"],
    async build(p) {
      const stocks = await prisma.itemStock.findMany({
        where: {
          ...shownIn(p.building.id),
          AND: [{ item: { active: true, ...itemFilter(p) } }],
          reorderLevel: { gt: 0 },
          quantity: { lte: prisma.itemStock.fields.reorderLevel },
        },
        include: { item: { include: { supplier: true, category: true } } },
        orderBy: [{ item: { supplier: { name: "asc" } } }, { item: { name: "asc" } }],
      });
      const items = stocks.map((st) => ({ ...st.item, quantity: st.quantity, reorderLevel: st.reorderLevel }));
      const rows = items.map((i) => ({
        sku: i.sku,
        name: i.name,
        supplier: i.supplier?.name ?? "",
        unit: i.unit,
        quantity: n(i.quantity),
        reorderLevel: n(i.reorderLevel),
        shortfall: round3(n(i.reorderLevel) - n(i.quantity)),
        costPrice: n(i.costPrice),
      }));
      const filters = await filterLabel(p);
      return {
        key: this.key,
        title: this.title,
        subtitle: `${filters} · As at ${new Date().toISOString().slice(0, 10)}`,
        columns: [
          { key: "sku", label: "SKU", width: 1.2 },
          { key: "name", label: "Item", width: 3 },
          { key: "supplier", label: "Supplier", width: 1.8 },
          { key: "unit", label: "Unit", width: 0.8 },
          { key: "quantity", label: "On Hand", format: "number", align: "right" },
          { key: "reorderLevel", label: "Reorder At", format: "number", align: "right" },
          { key: "shortfall", label: "Shortfall", format: "number", align: "right" },
        ],
        rows,
        summary: [{ label: "Items to reorder", value: rows.length }],
      };
    },
  },
  {
    key: "movements",
    title: "Stock Movements",
    description: "Every stock change in a period: received, taken, adjusted and counted.",
    params: ["dateRange", "movementType", "category"],
    async build(raw) {
      const p = defaultRange(raw);
      const where: Prisma.StockMovementWhereInput = {
        buildingId: p.building.id,
        createdAt: { gte: p.from, lte: p.to },
        ...(p.type ? { type: p.type as Prisma.StockMovementWhereInput["type"] } : {}),
        ...(p.categoryId ? { item: { categoryId: p.categoryId } } : {}),
      };
      const count = await prisma.stockMovement.count({ where });
      if (count > 20000) throw badRequest("Too many movements in this period; please choose a shorter date range.");
      const movements = await prisma.stockMovement.findMany({
        where,
        include: { item: true, user: true },
        orderBy: { createdAt: "asc" },
      });
      const rows = movements.map((m) => ({
        date: m.createdAt.toISOString(),
        sku: m.item.sku,
        name: m.item.name,
        type: m.type,
        quantity: n(m.quantity),
        quantityAfter: n(m.quantityAfter),
        value: round2(n(m.quantity) * n(m.unitCost ?? m.item.costPrice)),
        user: m.user?.name ?? "",
        reason: [m.reason, m.reference].filter(Boolean).join(" · "),
      }));
      const sumType = (t: string) => round3(rows.filter((r) => r.type === t).reduce((s, r) => s + r.quantity, 0));
      return {
        key: this.key,
        title: this.title,
        subtitle: `${p.building.name} · ${rangeLabel(p)}` + (p.type ? ` · ${p.type}` : ""),
        landscape: true,
        columns: [
          { key: "date", label: "Date", format: "datetime", width: 1.4 },
          { key: "sku", label: "SKU", width: 1.1 },
          { key: "name", label: "Item", width: 2.4 },
          { key: "type", label: "Type", width: 1 },
          { key: "quantity", label: "Change", format: "number", align: "right", width: 0.8 },
          { key: "quantityAfter", label: "Balance", format: "number", align: "right", width: 0.8 },
          { key: "value", label: "Value", format: "money", align: "right", width: 0.9 },
          { key: "user", label: "By", width: 1.2 },
          { key: "reason", label: "Reason / Ref", width: 2 },
        ],
        rows,
        summary: [
          { label: "Movements", value: rows.length },
          { label: "Units received", value: sumType("IN"), format: "number" },
          { label: "Units taken out", value: Math.abs(sumType("OUT")), format: "number" },
          { label: "Net adjustments", value: round3(sumType("ADJUSTMENT") + sumType("STOCKTAKE")), format: "number" },
        ],
      };
    },
  },
  {
    key: "usage",
    title: "Usage / Consumption by Item",
    description: "How much of each item was taken out of stock in a period.",
    params: ["dateRange", "category", "supplier"],
    async build(raw) {
      const p = defaultRange(raw);
      const grouped = await prisma.stockMovement.groupBy({
        by: ["itemId"],
        where: { buildingId: p.building.id, type: "OUT", createdAt: { gte: p.from, lte: p.to }, item: itemFilter(p) },
        _sum: { quantity: true },
        _count: { _all: true },
      });
      const items = await prisma.item.findMany({
        where: { id: { in: grouped.map((g) => g.itemId) } },
        include: { category: true },
      });
      const byId = new Map(items.map((i) => [i.id, i]));
      const days = Math.max(1, Math.round(((p.to?.getTime() ?? Date.now()) - (p.from?.getTime() ?? 0)) / 86_400_000));
      const rows = grouped
        .map((g) => {
          const i = byId.get(g.itemId)!;
          const used = Math.abs(n(g._sum.quantity));
          return {
            sku: i.sku,
            name: i.name,
            category: i.category?.name ?? "",
            unit: i.unit,
            times: g._count._all,
            used: round3(used),
            perDay: round2(used / days),
            value: round2(used * n(i.costPrice)),
          };
        })
        .sort((a, b) => b.value - a.value);
      return {
        key: this.key,
        title: this.title,
        subtitle: `${p.building.name} · ${rangeLabel(p)}`,
        columns: [
          { key: "sku", label: "SKU", width: 1.1 },
          { key: "name", label: "Item", width: 2.8 },
          { key: "category", label: "Category", width: 1.4 },
          { key: "unit", label: "Unit", width: 0.7 },
          { key: "times", label: "Times", format: "number", align: "right", width: 0.7 },
          { key: "used", label: "Qty Used", format: "number", align: "right", width: 0.9 },
          { key: "perDay", label: "Avg/Day", format: "number", align: "right", width: 0.8 },
          { key: "value", label: "Cost", format: "money", align: "right", width: 1 },
        ],
        rows,
        summary: [
          { label: "Items used", value: rows.length },
          { label: "Total cost of usage", value: round2(rows.reduce((s, r) => s + r.value, 0)), format: "money" },
        ],
      };
    },
  },
  {
    key: "deliveries",
    title: "Deliveries Received",
    description: "Stock received from suppliers (posted stock entries) in a period.",
    params: ["dateRange", "supplier"],
    async build(raw) {
      const p = defaultRange(raw);
      const entries = await prisma.stockEntry.findMany({
        where: {
          buildingId: p.building.id,
          status: "POSTED",
          postedAt: { gte: p.from, lte: p.to },
          ...(p.supplierId ? { supplierId: p.supplierId } : {}),
        },
        include: { supplier: true, createdBy: true, _count: { select: { lines: true } } },
        orderBy: { postedAt: "asc" },
      });
      const rows = entries.map((e) => ({
        date: (e.invoiceDate ?? e.postedAt ?? e.createdAt).toISOString(),
        supplier: e.supplier?.name ?? "",
        invoiceNumber: e.invoiceNumber ?? "",
        source: e.source === "INVOICE_SCAN" ? "Scanned" : "Manual",
        lines: e._count.lines,
        total: n(e.total),
        user: e.createdBy?.name ?? "",
      }));
      return {
        key: this.key,
        title: this.title,
        subtitle: `${await filterLabel(p)} · ${rangeLabel(p)}`,
        columns: [
          { key: "date", label: "Date", format: "date" },
          { key: "supplier", label: "Supplier", width: 2.2 },
          { key: "invoiceNumber", label: "Invoice #", width: 1.3 },
          { key: "source", label: "Entry", width: 0.9 },
          { key: "lines", label: "Lines", format: "number", align: "right", width: 0.7 },
          { key: "total", label: "Total", format: "money", align: "right" },
          { key: "user", label: "Entered By", width: 1.3 },
        ],
        rows,
        summary: [
          { label: "Deliveries", value: rows.length },
          { label: "Total value", value: round2(rows.reduce((s, r) => s + r.total, 0)), format: "money" },
        ],
      };
    },
  },
  {
    key: "stock-take-variance",
    title: "Stock Take Variance",
    description: "Counted vs expected quantities for a stock take.",
    params: ["stockTake"],
    async build(p) {
      if (!p.stockTakeId) throw badRequest("Choose a stock take");
      const take = await prisma.stockTake.findUnique({
        where: { id: p.stockTakeId },
        include: {
          lines: { include: { item: true }, orderBy: { item: { name: "asc" } } },
          completedBy: true,
        },
      });
      if (!take || take.buildingId !== p.building.id) throw notFound("Stock take");
      const rows = take.lines.map((l) => {
        const expected = n(l.expectedQty);
        const counted = l.countedQty === null ? null : n(l.countedQty);
        const variance = counted === null ? null : round3(counted - expected);
        return {
          sku: l.item.sku,
          name: l.item.name,
          unit: l.item.unit,
          expected,
          counted,
          variance,
          varianceValue: variance === null ? null : round2(variance * n(l.item.costPrice)),
        };
      });
      const counted = rows.filter((r) => r.counted !== null);
      const status = take.status === "COMPLETED" ? `Completed ${fmtDate(take.completedAt ?? undefined)}` : take.status.replace("_", " ").toLowerCase();
      return {
        key: this.key,
        title: `${this.title}: ${take.name}`,
        subtitle: `${p.building.name} · Started ${fmtDate(take.createdAt)} · ${status}`,
        columns: [
          { key: "sku", label: "SKU", width: 1.1 },
          { key: "name", label: "Item", width: 3 },
          { key: "unit", label: "Unit", width: 0.7 },
          { key: "expected", label: "Expected", format: "number", align: "right" },
          { key: "counted", label: "Counted", format: "number", align: "right" },
          { key: "variance", label: "Variance", format: "number", align: "right" },
          { key: "varianceValue", label: "Variance Value", format: "money", align: "right", width: 1.2 },
        ],
        rows,
        summary: [
          { label: "Items counted", value: `${counted.length} of ${rows.length}` },
          { label: "Items with a variance", value: counted.filter((r) => r.variance !== 0).length },
          {
            label: "Net variance value",
            value: round2(counted.reduce((s, r) => s + (r.varianceValue ?? 0), 0)),
            format: "money",
          },
        ],
      };
    },
  },
];

export function getReport(key: string) {
  const def = REPORTS.find((r) => r.key === key);
  if (!def) throw notFound("Report");
  return def;
}
