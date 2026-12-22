import { prisma, Prisma } from "../db.js";
import { round2, round3, shownIn } from "../lib/stock.js";

/**
 * Data for the visual analytics on the Reports page.
 * Money values are cost values: quantity x unit cost recorded on each movement.
 */
export async function buildAnalytics({ months, categoryId, buildingId }: { months: number; categoryId?: string; buildingId: string }) {
  const now = new Date();
  // Start of the first month in the window (UTC, matching how timestamps are stored).
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  const catSql = categoryId ? Prisma.sql`AND i."categoryId" = ${categoryId}` : Prisma.empty;
  const itemWhere: Prisma.ItemWhereInput = { active: true, ...(categoryId ? { categoryId } : {}) };
  // Movements and stock of this building only.
  const mb = Prisma.sql`AND m."buildingId" = ${buildingId}`;

  const [monthlyRows, categoryUsage, stockByCategory, topItems, weekdayRows, slowRows, stockValueRow, lowStockCount] =
    await Promise.all([
      // Used / received per month
      prisma.$queryRaw<{ month: string; used: string; received: string; usedQty: string }[]>`
        SELECT to_char(date_trunc('month', m."createdAt"), 'YYYY-MM') AS month,
               COALESCE(SUM(CASE WHEN m."type" = 'OUT' THEN -m."quantity" * COALESCE(m."unitCost", i."costPrice") END), 0)::text AS used,
               COALESCE(SUM(CASE WHEN m."type" = 'IN' THEN m."quantity" * COALESCE(m."unitCost", i."costPrice") END), 0)::text AS received,
               COALESCE(SUM(CASE WHEN m."type" = 'OUT' THEN -m."quantity" END), 0)::text AS "usedQty"
        FROM "StockMovement" m JOIN "Item" i ON i."id" = m."itemId"
        WHERE m."createdAt" >= ${start} ${catSql} ${mb}
        GROUP BY 1 ORDER BY 1`,

      // Usage cost by category
      prisma.$queryRaw<{ name: string | null; value: string }[]>`
        SELECT c."name" AS name,
               SUM(-m."quantity" * COALESCE(m."unitCost", i."costPrice"))::text AS value
        FROM "StockMovement" m
        JOIN "Item" i ON i."id" = m."itemId"
        LEFT JOIN "Category" c ON c."id" = i."categoryId"
        WHERE m."type" = 'OUT' AND m."createdAt" >= ${start} ${catSql} ${mb}
        GROUP BY c."name"`,

      // Current stock value by category
      prisma.$queryRaw<{ name: string | null; value: string }[]>`
        SELECT c."name" AS name, SUM(s."quantity" * i."costPrice")::text AS value
        FROM "ItemStock" s
        JOIN "Item" i ON i."id" = s."itemId"
        LEFT JOIN "Category" c ON c."id" = i."categoryId"
        WHERE s."buildingId" = ${buildingId} AND i."active" = true AND s."quantity" > 0 ${catSql}
        GROUP BY c."name"`,

      // Most consumed items (by cost)
      prisma.$queryRaw<{ id: string; name: string; unit: string; qty: string; cost: string; times: bigint }[]>`
        SELECT i."id", i."name", i."unit",
               SUM(-m."quantity")::text AS qty,
               SUM(-m."quantity" * COALESCE(m."unitCost", i."costPrice"))::text AS cost,
               COUNT(*) AS times
        FROM "StockMovement" m JOIN "Item" i ON i."id" = m."itemId"
        WHERE m."type" = 'OUT' AND m."createdAt" >= ${start} ${catSql} ${mb}
        GROUP BY i."id", i."name", i."unit"
        ORDER BY SUM(-m."quantity" * COALESCE(m."unitCost", i."costPrice")) DESC
        LIMIT 10`,

      // Usage by day of week (0 = Sunday)
      prisma.$queryRaw<{ dow: number; value: string }[]>`
        SELECT EXTRACT(DOW FROM m."createdAt")::int AS dow,
               SUM(-m."quantity" * COALESCE(m."unitCost", i."costPrice"))::text AS value
        FROM "StockMovement" m JOIN "Item" i ON i."id" = m."itemId"
        WHERE m."type" = 'OUT' AND m."createdAt" >= ${start} ${catSql} ${mb}
        GROUP BY 1`,

      // Items holding stock that nobody used in the period
      prisma.$queryRaw<{ id: string; name: string; unit: string; quantity: string; value: string; lastUsed: Date | null }[]>`
        SELECT i."id", i."name", i."unit", s."quantity"::text AS quantity,
               (s."quantity" * i."costPrice")::text AS value,
               (SELECT MAX(m2."createdAt") FROM "StockMovement" m2
                WHERE m2."itemId" = i."id" AND m2."buildingId" = s."buildingId" AND m2."type" = 'OUT') AS "lastUsed"
        FROM "ItemStock" s JOIN "Item" i ON i."id" = s."itemId"
        WHERE s."buildingId" = ${buildingId} AND i."active" = true AND s."quantity" > 0 ${catSql}
          AND NOT EXISTS (
            SELECT 1 FROM "StockMovement" m
            WHERE m."itemId" = i."id" AND m."buildingId" = s."buildingId" AND m."type" = 'OUT' AND m."createdAt" >= ${start}
          )
        ORDER BY s."quantity" * i."costPrice" DESC
        LIMIT 10`,

      prisma.$queryRaw<{ value: string | null }[]>`
        SELECT SUM(s."quantity" * i."costPrice")::text AS value
        FROM "ItemStock" s JOIN "Item" i ON i."id" = s."itemId"
        WHERE s."buildingId" = ${buildingId} AND i."active" = true ${catSql}`,

      prisma.itemStock.count({
        where: { ...shownIn(buildingId), AND: [{ item: itemWhere }], reorderLevel: { gt: 0 }, quantity: { lte: prisma.itemStock.fields.reorderLevel } },
      }),
    ]);

  // Every month in the window, including ones with no activity.
  const byMonth = new Map(monthlyRows.map((r) => [r.month, r]));
  const monthly = Array.from({ length: months }, (_, k) => {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + k, 1));
    const key = d.toISOString().slice(0, 7);
    const r = byMonth.get(key);
    return {
      month: key,
      used: round2(Number(r?.used ?? 0)),
      received: round2(Number(r?.received ?? 0)),
      partial: k === months - 1, // the current month is still running
    };
  });

  // Average over complete months only, so the running month doesn't drag it down.
  const full = monthly.filter((m) => !m.partial);
  const basis = full.length ? full : monthly;
  const avgMonthlyUsed = round2(basis.reduce((s, m) => s + m.used, 0) / basis.length);
  const usedTotal = round2(monthly.reduce((s, m) => s + m.used, 0));
  const receivedTotal = round2(monthly.reduce((s, m) => s + m.received, 0));

  // Fractional months elapsed in the window, for per-month item averages.
  const monthsElapsed = Math.max(1, months - 1 + now.getUTCDate() / 30.4);

  const weekday = Array.from({ length: 7 }, (_, dow) => ({
    dow,
    value: round2(Number(weekdayRows.find((w) => Number(w.dow) === dow)?.value ?? 0)),
  }));

  const slices = (rows: { name: string | null; value: string }[]) =>
    foldSlices(rows.map((r) => ({ name: r.name ?? "No category", value: round2(Number(r.value)) })).filter((r) => r.value > 0));

  return {
    period: { start: start.toISOString(), months },
    kpis: {
      stockValue: round2(Number(stockValueRow[0]?.value ?? 0)),
      usedTotal,
      receivedTotal,
      avgMonthlyUsed,
      lowStockCount,
    },
    monthly,
    usageByCategory: slices(categoryUsage),
    stockByCategory: slices(stockByCategory),
    topItems: topItems.map((t) => ({
      id: t.id,
      name: t.name,
      unit: t.unit,
      qty: round3(Number(t.qty)),
      cost: round2(Number(t.cost)),
      times: Number(t.times),
      avgQtyPerMonth: round2(Number(t.qty) / monthsElapsed),
    })),
    weekday,
    slowMovers: slowRows.map((s) => ({
      id: s.id,
      name: s.name,
      unit: s.unit,
      quantity: round3(Number(s.quantity)),
      value: round2(Number(s.value)),
      lastUsed: s.lastUsed ? new Date(s.lastUsed).toISOString() : null,
    })),
  };
}

/** Keep the 6 largest slices and fold the rest into "Other" so a pie stays readable. */
function foldSlices(input: { name: string; value: number }[], max = 6) {
  const rows = [...input].sort((a, b) => b.value - a.value);
  if (rows.length <= max) return rows;
  const head = rows.slice(0, max - 1);
  const other = round2(rows.slice(max - 1).reduce((s, r) => s + r.value, 0));
  return [...head, { name: "Other", value: other }];
}
