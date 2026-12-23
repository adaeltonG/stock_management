import { Router } from "express";
import { z } from "zod";
import { prisma, Prisma } from "../db.js";
import { badRequest, notFound, param } from "../lib/http.js";
import { applyMovement, round3, shownIn, stockOf } from "../lib/stock.js";
import { requireRole } from "../middleware/auth.js";
import { audit } from "../lib/audit.js";
import { assertBuildingAccess, bid } from "../middleware/building.js";

export const stockTakesRouter = Router();

stockTakesRouter.get("/", async (req, res) => {
  const takes = await prisma.stockTake.findMany({
    where: { buildingId: bid(req) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      startedBy: { select: { id: true, name: true } },
      completedBy: { select: { id: true, name: true } },
      _count: { select: { lines: true } },
    },
  });
  const counted = await prisma.stockTakeLine.groupBy({
    by: ["stockTakeId"],
    where: { countedQty: { not: null }, stockTakeId: { in: takes.map((t) => t.id) } },
    _count: { _all: true },
  });
  const countedMap = new Map(counted.map((c) => [c.stockTakeId, c._count._all]));
  res.json({ stockTakes: takes.map((t) => ({ ...t, countedLines: countedMap.get(t.id) ?? 0 })) });
});

const createSchema = z.object({
  name: z.string().trim().min(1, "Give the stock take a name"),
  categoryId: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});

stockTakesRouter.post("/", requireRole("MANAGER"), async (req, res) => {
  const body = createSchema.parse(req.body);
  // Snapshot of what the system thinks is on the shelves in this building.
  const stocks = await prisma.itemStock.findMany({
    where: { ...shownIn(bid(req)), AND: [{ item: { active: true, ...(body.categoryId ? { categoryId: body.categoryId } : {}) } }] },
    select: { itemId: true, quantity: true },
  });
  const items = stocks.map((s) => ({ id: s.itemId, quantity: s.quantity }));
  if (items.length === 0) throw badRequest("There are no items to count");
  const stockTake = await prisma.stockTake.create({
    data: {
      buildingId: bid(req),
      name: body.name,
      notes: body.notes || null,
      startedById: req.user!.id,
      lines: { create: items.map((i) => ({ itemId: i.id, expectedQty: i.quantity })) },
    },
  });
  await audit(req, { action: "stocktake.start", summary: `Started stock take "${stockTake.name}" (${items.length} items)`, entity: "stocktake", entityId: stockTake.id });
  res.status(201).json({ stockTake });
});

stockTakesRouter.get("/:id", async (req, res) => {
  const stockTake = await prisma.stockTake.findUnique({
    where: { id: param(req, "id") },
    include: {
      building: { select: { id: true, name: true } },
      startedBy: { select: { id: true, name: true } },
      completedBy: { select: { id: true, name: true } },
      lines: {
        include: {
          item: {
            select: {
              id: true,
              name: true,
              sku: true,
              barcode: true,
              unit: true,
              costPrice: true,
              category: { select: { id: true, name: true } },
            },
          },
          countedBy: { select: { id: true, name: true } },
        },
        orderBy: { item: { name: "asc" } },
      },
    },
  });
  if (!stockTake) throw notFound("Stock take");
  assertBuildingAccess(req, stockTake.buildingId);
  // Current system quantity in this building, per item.
  const stocks = await prisma.itemStock.findMany({
    where: { buildingId: stockTake.buildingId, itemId: { in: stockTake.lines.map((l) => l.itemId) } },
    select: { itemId: true, quantity: true },
  });
  const qtyOf = new Map(stocks.map((s) => [s.itemId, s.quantity]));
  res.json({
    stockTake: {
      ...stockTake,
      lines: stockTake.lines.map((l) => ({ ...l, item: { ...l.item, quantity: qtyOf.get(l.itemId) ?? 0 } })),
    },
  });
});

const countSchema = z
  .object({
    countedQty: z.coerce.number().min(0).nullable().optional(),
    add: z.coerce.number().optional(),
  })
  .refine((v) => v.countedQty !== undefined || v.add !== undefined, "Provide countedQty or add");

/** Record a count for one item. `add` increments (used when scanning item by item). */
stockTakesRouter.put("/:id/lines/:itemId", async (req, res) => {
  const stockTakeId = param(req, "id");
  const itemId = param(req, "itemId");
  const body = countSchema.parse(req.body);
  const line = await prisma.$transaction(async (tx) => {
    const take = await tx.stockTake.findUnique({ where: { id: stockTakeId }, select: { status: true, buildingId: true } });
    if (!take) throw notFound("Stock take");
    assertBuildingAccess(req, take.buildingId);
    if (take.status !== "IN_PROGRESS") throw badRequest("This stock take is closed");
    let existing = await tx.stockTakeLine.findUnique({
      where: { stockTakeId_itemId: { stockTakeId, itemId } },
    });
    if (!existing) {
      // Item was not part of the original snapshot (new item, or outside the category): add it.
      const item = await tx.item.findUnique({ where: { id: itemId }, select: { id: true } });
      if (!item) throw notFound("Item");
      const { quantity } = await stockOf(tx, itemId, take.buildingId);
      existing = await tx.stockTakeLine.create({ data: { stockTakeId, itemId, expectedQty: quantity } });
    }
    let counted: number | null;
    if (body.add !== undefined) counted = Math.max(0, round3(Number(existing.countedQty ?? 0) + body.add));
    else counted = body.countedQty ?? null;
    return tx.stockTakeLine.update({
      where: { id: existing.id },
      data: {
        countedQty: counted,
        countedAt: counted === null ? null : new Date(),
        countedById: counted === null ? null : req.user!.id,
      },
      include: { countedBy: { select: { id: true, name: true } } },
    });
  });
  res.json({ line });
});

const completeSchema = z.object({
  // What to do with items nobody counted: leave the system quantity, or treat as zero.
  uncounted: z.enum(["ignore", "zero"]).default("ignore"),
});

stockTakesRouter.post("/:id/complete", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const { uncounted } = completeSchema.parse(req.body ?? {});
  const result = await prisma.$transaction(
    async (tx) => {
      const take = await tx.stockTake.findUnique({ where: { id }, include: { lines: true } });
      if (!take) throw notFound("Stock take");
      assertBuildingAccess(req, take.buildingId);
      if (take.status !== "IN_PROGRESS") throw badRequest("This stock take is already closed");
      let adjusted = 0;
      for (const line of take.lines) {
        let counted = line.countedQty === null ? null : Number(line.countedQty);
        if (counted === null) {
          if (uncounted === "ignore") continue;
          counted = 0;
        }
        const item = await tx.item.findUnique({ where: { id: line.itemId }, select: { costPrice: true } });
        if (!item) continue;
        const { quantity: current } = await stockOf(tx, line.itemId, take.buildingId);
        // Record the system quantity at the moment of closing, so variance is accurate
        // even if stock moved while counting was in progress.
        await tx.stockTakeLine.update({
          where: { id: line.id },
          data: { expectedQty: current, countedQty: counted },
        });
        const delta = round3(counted - current);
        if (delta !== 0) {
          await applyMovement(tx, {
            itemId: line.itemId,
            buildingId: take.buildingId,
            type: "STOCKTAKE",
            delta,
            userId: req.user!.id,
            unitCost: Number(item.costPrice),
            reason: `Stock take: ${take.name}`,
            stockTakeId: take.id,
          });
          adjusted++;
        }
      }
      await tx.stockTake.update({
        where: { id },
        data: { status: "COMPLETED", completedAt: new Date(), completedById: req.user!.id },
      });
      return { adjusted, name: take.name };
    },
    { timeout: 120_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
  await audit(req, {
    action: "stocktake.complete",
    summary: `Completed stock take "${result.name}": ${result.adjusted} item${result.adjusted === 1 ? "" : "s"} corrected${uncounted === "zero" ? ", uncounted items set to zero" : ""}`,
    entity: "stocktake",
    entityId: id,
  });
  res.json({ adjusted: result.adjusted });
});

stockTakesRouter.post("/:id/cancel", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const take = await prisma.stockTake.findUnique({ where: { id } });
  if (!take) throw notFound("Stock take");
  assertBuildingAccess(req, take.buildingId);
  if (take.status !== "IN_PROGRESS") throw badRequest("This stock take is already closed");
  await prisma.stockTake.update({ where: { id }, data: { status: "CANCELLED", completedAt: new Date(), completedById: req.user!.id } });
  await audit(req, { action: "stocktake.cancel", summary: `Cancelled stock take "${take.name}"`, entity: "stocktake", entityId: id });
  res.json({ ok: true });
});
