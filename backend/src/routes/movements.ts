import { Router } from "express";
import { z } from "zod";
import { prisma, Prisma } from "../db.js";
import { badRequest, q, qDate, qInt } from "../lib/http.js";
import { applyMovement } from "../lib/stock.js";
import { bid } from "../middleware/building.js";

export const movementsRouter = Router();

const types = ["IN", "OUT", "ADJUSTMENT", "STOCKTAKE"] as const;

movementsRouter.get("/", async (req, res) => {
  const page = qInt(req, "page", 1);
  const pageSize = qInt(req, "pageSize", 50, 500);
  const where: Prisma.StockMovementWhereInput = { buildingId: bid(req) };
  const type = q(req, "type");
  if (type && (types as readonly string[]).includes(type)) where.type = type as (typeof types)[number];
  const itemId = q(req, "itemId");
  if (itemId) where.itemId = itemId;
  const userId = q(req, "userId");
  if (userId) where.userId = userId;
  // Staff only ever see their own movements (the employee app's "Today" list).
  if (req.user!.role === "STAFF" || q(req, "mine") === "true") where.userId = req.user!.id;
  const from = qDate(req, "from");
  const to = qDate(req, "to", true);
  if (from || to) where.createdAt = { gte: from, lte: to };
  const search = q(req, "q");
  if (search) {
    where.OR = [
      { item: { name: { contains: search, mode: "insensitive" } } },
      { item: { sku: { contains: search, mode: "insensitive" } } },
      { reason: { contains: search, mode: "insensitive" } },
      { reference: { contains: search, mode: "insensitive" } },
    ];
  }
  const [movements, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        item: {
          select: {
            id: true,
            name: true,
            sku: true,
            unit: true,
            imagePath: true,
            packs: { orderBy: [{ sortOrder: "asc" }, { size: "asc" }], select: { name: true, size: true } },
          },
        },
        user: { select: { id: true, name: true } },
      },
    }),
    prisma.stockMovement.count({ where }),
  ]);
  res.json({
    movements: movements.map(({ item, ...m }) => ({
      ...m,
      item: { id: item.id, name: item.name, sku: item.sku, unit: item.unit, packs: item.packs, image: item.imagePath ? item.imagePath.replace(/\.[^.]+$/, "").split("-").pop() : null },
    })),
    total,
    page,
    pageSize,
  });
});

const withdrawSchema = z.object({
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1),
        quantity: z.coerce.number().positive("Quantity must be more than 0"),
        // How it was taken, e.g. "2 × Pack of 24"; kept with the movement's reference.
        detail: z.string().trim().max(60).optional(),
      }),
    )
    .min(1, "Add at least one item"),
  reason: z.string().trim().max(200).optional(),
  reference: z.string().trim().max(200).optional(),
});

/** Take items out of stock (used by the pick / scan screen). Any signed-in user. */
movementsRouter.post("/withdraw", async (req, res) => {
  const body = withdrawSchema.parse(req.body);
  // Merge duplicate lines for the same item.
  const merged = new Map<string, { quantity: number; details: string[] }>();
  for (const l of body.lines) {
    const m = merged.get(l.itemId) ?? { quantity: 0, details: [] };
    m.quantity += l.quantity;
    if (l.detail) m.details.push(l.detail);
    merged.set(l.itemId, m);
  }
  if (merged.size === 0) throw badRequest("Add at least one item");

  const movements = await prisma.$transaction(async (tx) => {
    const out = [];
    for (const [itemId, { quantity, details }] of merged) {
      const item = await tx.item.findUnique({ where: { id: itemId }, select: { costPrice: true, active: true } });
      if (!item || !item.active) throw badRequest("One of the items no longer exists");
      out.push(
        await applyMovement(tx, {
          itemId,
          buildingId: bid(req),
          type: "OUT",
          delta: -quantity,
          reason: body.reason || "Taken from stock",
          reference: [body.reference, details.join(" + ")].filter(Boolean).join(" · ").slice(0, 250) || undefined,
          userId: req.user!.id,
          unitCost: Number(item.costPrice),
          preventNegative: true,
        }),
      );
    }
    return out;
  });
  res.status(201).json({ movements });
});
