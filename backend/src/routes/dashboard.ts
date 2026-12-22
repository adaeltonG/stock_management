import { Router } from "express";
import { prisma } from "../db.js";
import { round2, shownIn } from "../lib/stock.js";
import { bid } from "../middleware/building.js";

export const dashboardRouter = Router();

dashboardRouter.get("/", async (req, res) => {
  const buildingId = bid(req);
  const shown = shownIn(buildingId);
  const lowWhere = {
    ...shown,
    AND: [{ item: { active: true } }],
    reorderLevel: { gt: 0 },
    quantity: { lte: prisma.itemStock.fields.reorderLevel },
  };
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);

  const [itemCount, valueRow, lowStock, outOfStock, movementsToday, recent, draftEntries, openTakes, usage] =
    await Promise.all([
      prisma.itemStock.count({ where: { ...shown, AND: [{ item: { active: true } }] } }),
      prisma.$queryRaw<{ value: string | null }[]>`
        SELECT SUM(s."quantity" * i."costPrice")::text AS value
        FROM "ItemStock" s JOIN "Item" i ON i."id" = s."itemId"
        WHERE i."active" = true AND s."buildingId" = ${buildingId}`,
      prisma.itemStock.findMany({
        where: lowWhere,
        select: { quantity: true, reorderLevel: true, item: { select: { id: true, name: true, sku: true, unit: true } } },
        orderBy: { quantity: "asc" },
        take: 8,
      }),
      prisma.itemStock.count({ where: { ...shown, AND: [{ item: { active: true } }, { quantity: { lte: 0 } }] } }),
      prisma.stockMovement.count({ where: { buildingId, createdAt: { gte: startOfDay } } }),
      prisma.stockMovement.findMany({
        where: { buildingId },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { item: { select: { id: true, name: true, unit: true } }, user: { select: { name: true } } },
      }),
      prisma.stockEntry.count({ where: { buildingId, status: "DRAFT" } }),
      prisma.stockTake.count({ where: { buildingId, status: "IN_PROGRESS" } }),
      prisma.$queryRaw<{ day: Date; out: string; in: string }[]>`
        SELECT date_trunc('day', "createdAt") AS day,
               COALESCE(SUM(CASE WHEN "type" = 'OUT' THEN -"quantity" * COALESCE("unitCost", 0) END), 0)::text AS out,
               COALESCE(SUM(CASE WHEN "type" = 'IN' THEN "quantity" * COALESCE("unitCost", 0) END), 0)::text AS in
        FROM "StockMovement"
        WHERE "createdAt" >= ${thirtyDaysAgo} AND "buildingId" = ${buildingId}
        GROUP BY 1 ORDER BY 1`,
    ]);
  const lowStockCount = await prisma.itemStock.count({ where: lowWhere });

  res.json({
    itemCount,
    stockValue: round2(Number(valueRow[0]?.value ?? 0)),
    lowStockCount,
    outOfStock,
    movementsToday,
    draftEntries,
    openTakes,
    lowStock: lowStock.map(({ item, quantity, reorderLevel }) => ({ ...item, quantity, reorderLevel })),
    recent,
    daily: usage.map((u) => ({ day: u.day.toISOString().slice(0, 10), out: round2(Number(u.out)), in: round2(Number(u.in)) })),
  });
});
