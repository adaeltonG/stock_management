import { Router } from "express";
import { z } from "zod";
import { prisma, Prisma } from "../db.js";
import { badRequest, notFound, param, q, qInt } from "../lib/http.js";
import { applyMovement, ensureStocks, nextSku, round3, stockOf } from "../lib/stock.js";
import { requireRole } from "../middleware/auth.js";
import { bid } from "../middleware/building.js";

export const itemsRouter = Router();

const itemInclude = {
  category: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
} as const;

/** Item with the quantity and reorder level of one building flattened in, as the frontend expects. */
async function withStock<T extends { id: string }>(item: T, buildingId: string) {
  return { ...item, ...(await stockOf(prisma, item.id, buildingId)) };
}

function itemWhere(params: {
  search?: string;
  categoryId?: string;
  supplierId?: string;
  active?: string;
}): Prisma.ItemWhereInput {
  const where: Prisma.ItemWhereInput = {};
  if (params.active !== "all") where.active = params.active !== "false";
  if (params.search) {
    const s = params.search.trim();
    where.OR = [
      { name: { contains: s, mode: "insensitive" } },
      { sku: { contains: s, mode: "insensitive" } },
      { barcode: { contains: s, mode: "insensitive" } },
      { description: { contains: s, mode: "insensitive" } },
    ];
  }
  if (params.categoryId === "none") where.categoryId = null;
  else if (params.categoryId) where.categoryId = params.categoryId;
  if (params.supplierId) where.supplierId = params.supplierId;
  return where;
}

/** Stock-level filter within the current building. */
function stockWhere(buildingId: string, status?: string): Prisma.ItemStockWhereInput {
  const where: Prisma.ItemStockWhereInput = { buildingId };
  if (status === "low") {
    where.reorderLevel = { gt: 0 };
    where.quantity = { lte: prisma.itemStock.fields.reorderLevel };
  } else if (status === "out") {
    where.quantity = { lte: 0 };
  }
  return where;
}

const sortable = new Set(["name", "sku", "quantity", "updatedAt", "costPrice"]);

itemsRouter.get("/", async (req, res) => {
  const page = qInt(req, "page", 1);
  const pageSize = qInt(req, "pageSize", 50, 1000);
  const sortKey = sortable.has(q(req, "sort") ?? "") ? q(req, "sort")! : "name";
  const dir = q(req, "dir") === "desc" ? "desc" : "asc";
  const where: Prisma.ItemStockWhereInput = {
    ...stockWhere(bid(req), q(req, "status")),
    item: itemWhere({
      search: q(req, "q"),
      categoryId: q(req, "categoryId"),
      supplierId: q(req, "supplierId"),
      active: q(req, "active"),
    }),
  };
  const orderBy: Prisma.ItemStockOrderByWithRelationInput[] =
    sortKey === "quantity" ? [{ quantity: dir }, { item: { name: "asc" } }] : [{ item: { [sortKey]: dir } }];
  const [rows, total] = await Promise.all([
    prisma.itemStock.findMany({
      where,
      include: { item: { include: itemInclude } },
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.itemStock.count({ where }),
  ]);
  const items = rows.map(({ item, quantity, reorderLevel }) => ({ ...item, quantity, reorderLevel }));
  res.json({ items, total, page, pageSize });
});

/** Exact lookup by barcode or SKU, used by the scanners. */
itemsRouter.get("/lookup", async (req, res) => {
  const code = q(req, "code")?.trim();
  if (!code) throw badRequest("code is required");
  const item = await prisma.item.findFirst({
    where: {
      active: true,
      OR: [{ barcode: code }, { sku: { equals: code, mode: "insensitive" } }],
    },
    include: itemInclude,
  });
  if (!item) throw notFound(`No item with barcode or SKU "${code}"`);
  res.json({ item: await withStock(item, bid(req)) });
});

itemsRouter.get("/:id", async (req, res) => {
  const item = await prisma.item.findUnique({
    where: { id: param(req, "id") },
    include: {
      ...itemInclude,
      movements: {
        where: { buildingId: bid(req) },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { user: { select: { id: true, name: true } } },
      },
      stocks: {
        where: { building: { active: true } },
        select: { quantity: true, reorderLevel: true, building: { select: { id: true, name: true } } },
        orderBy: [{ building: { sortOrder: "asc" } }, { building: { name: "asc" } }],
      },
    },
  });
  if (!item) throw notFound("Item");
  res.json({ item: await withStock(item, bid(req)) });
});

const optStr = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));
const num = z.coerce.number().refine(Number.isFinite, "Must be a number");

const itemSchema = z.object({
  sku: optStr,
  barcode: optStr,
  name: z.string().trim().min(1, "Name is required"),
  description: optStr,
  unit: z.string().trim().min(1).default("unit"),
  categoryId: optStr,
  supplierId: optStr,
  costPrice: num.min(0).default(0),
  reorderLevel: num.min(0).default(0),
  active: z.boolean().optional(),
});

itemsRouter.post("/", requireRole("MANAGER"), async (req, res) => {
  const body = itemSchema.extend({ quantity: num.min(0).default(0) }).parse(req.body);
  const { quantity, reorderLevel, ...data } = body;
  const buildingId = bid(req);
  const item = await prisma.$transaction(async (tx) => {
    const created = await tx.item.create({
      data: { ...data, sku: data.sku ?? (await nextSku(tx)) },
    });
    // Same reorder level everywhere to start with; each building can change its own later.
    await ensureStocks(tx, [created.id], reorderLevel);
    if (quantity > 0) {
      await applyMovement(tx, {
        itemId: created.id,
        buildingId,
        type: "ADJUSTMENT",
        delta: quantity,
        reason: "Opening stock",
        userId: req.user!.id,
        unitCost: data.costPrice,
      });
    }
    return tx.item.findUniqueOrThrow({ where: { id: created.id }, include: itemInclude });
  });
  res.status(201).json({ item: await withStock(item, buildingId) });
});

itemsRouter.patch("/:id", requireRole("MANAGER"), async (req, res) => {
  const { reorderLevel, ...data } = itemSchema.partial().parse(req.body);
  if (data.sku === null) delete data.sku; // SKU cannot be cleared
  const id = param(req, "id");
  const item = await prisma.$transaction(async (tx) => {
    const updated = await tx.item.update({
      where: { id },
      data: data as Prisma.ItemUncheckedUpdateInput,
      include: itemInclude,
    });
    // The reorder level belongs to the building being edited.
    if (reorderLevel !== undefined) {
      await tx.itemStock.upsert({
        where: { itemId_buildingId: { itemId: id, buildingId: bid(req) } },
        create: { itemId: id, buildingId: bid(req), reorderLevel },
        update: { reorderLevel },
      });
    }
    return updated;
  });
  res.json({ item: await withStock(item, bid(req)) });
});

itemsRouter.delete("/:id", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const movements = await prisma.stockMovement.count({ where: { itemId: id } });
  if (movements > 0) {
    // Keep history intact: archive instead of deleting.
    await prisma.item.update({ where: { id }, data: { active: false } });
    return res.json({ ok: true, archived: true });
  }
  await prisma.item.delete({ where: { id } });
  res.json({ ok: true, archived: false });
});

const adjustSchema = z
  .object({
    newQuantity: num.min(0).optional(),
    delta: num.optional(),
    reason: z.string().trim().min(1, "Please give a reason for the adjustment"),
  })
  .refine((v) => v.newQuantity !== undefined || v.delta !== undefined, "Provide newQuantity or delta");

/** Manual correction of the quantity on hand. */
itemsRouter.post("/:id/adjust", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const body = adjustSchema.parse(req.body);
  const movement = await prisma.$transaction(async (tx) => {
    const item = await tx.item.findUnique({ where: { id } });
    if (!item) throw notFound("Item");
    const { quantity } = await stockOf(tx, id, bid(req));
    const delta = body.newQuantity !== undefined ? round3(body.newQuantity - quantity) : body.delta!;
    if (delta === 0) throw badRequest("Quantity is unchanged");
    return applyMovement(tx, {
      itemId: id,
      buildingId: bid(req),
      type: "ADJUSTMENT",
      delta,
      reason: body.reason,
      userId: req.user!.id,
      unitCost: Number(item.costPrice),
      preventNegative: true,
    });
  });
  res.json({ movement });
});
