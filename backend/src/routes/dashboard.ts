import { Router } from "express";
import { prisma } from "../db.js";
import { round2 } from "../lib/stock.js";

export const dashboardRouter = Router();

dashboardRouter.get("/", async (_req, res) => {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);

  const [itemCount, valueRow, lowStock, outOfStock, movementsToday, recent, draftEntries, openTakes, usage] =
    await Promise.all([
      prisma.item.count({ where: { active: true } }),
      prisma.$queryRaw<{ value: string | null }[]>`SELECT SUM("quantity" * "costPrice")::text AS value FROM "Item" WHERE "active" = true`,
      prisma.item.findMany({
        where: { active: true, reorderLevel: { gt: 0 }, quantity: { lte: prisma.item.fields.reorderLevel } },
        select: { id: true, name: true, sku: true, unit: true, quantity: true, reorderLevel: true },
        orderBy: { quantity: "asc" },
        take: 8,
      }),
      prisma.item.count({ where: { active: true, quantity: { lte: 0 } } }),
      prisma.stockMovement.count({ where: { createdAt: { gte: startOfDay } } }),
      prisma.stockMovement.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { item: { select: { id: true, name: true, unit: true } }, user: { select: { name: true } } },
      }),
      prisma.stockEntry.count({ where: { status: "DRAFT" } }),
      prisma.stockTake.count({ where: { status: "IN_PROGRESS" } }),
      prisma.$queryRaw<{ day: Date; out: string; in: string }[]>`
        SELECT date_trunc('day', "createdAt") AS day,
               COALESCE(SUM(CASE WHEN "type" = 'OUT' THEN -"quantity" * COALESCE("unitCost", 0) END), 0)::text AS out,
               COALESCE(SUM(CASE WHEN "type" = 'IN' THEN "quantity" * COALESCE("unitCost", 0) END), 0)::text AS in
        FROM "StockMovement"
        WHERE "createdAt" >= ${thirtyDaysAgo}
        GROUP BY 1 ORDER BY 1`,
    ]);
  const lowStockCount = await prisma.item.count({
    where: { active: true, reorderLevel: { gt: 0 }, quantity: { lte: prisma.item.fields.reorderLevel } },
  });

  res.json({
    itemCount,
    stockValue: round2(Number(valueRow[0]?.value ?? 0)),
    lowStockCount,
    outOfStock,
    movementsToday,
    draftEntries,
    openTakes,
    lowStock,
    recent,
    daily: usage.map((u) => ({ day: u.day.toISOString().slice(0, 10), out: round2(Number(u.out)), in: round2(Number(u.in)) })),
  });
});
