import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Router } from "express";
import sharp from "sharp";
import { config } from "../config.js";
import { imageUpload } from "../lib/upload.js";
import { z } from "zod";
import { prisma, Prisma } from "../db.js";
import { badRequest, HttpError, notFound, onlySent, param, q, qInt } from "../lib/http.js";
import { applyMovement, availableIn, ensureStocks, nextSku, round3, shownIn, stockOf } from "../lib/stock.js";
import { requireRole } from "../middleware/auth.js";
import { audit, changes, fieldList } from "../lib/audit.js";
import { bid } from "../middleware/building.js";

export const itemsRouter = Router();

const photoDir = path.join(config.uploadDir, "items");
fs.mkdirSync(photoDir, { recursive: true });

const itemInclude = {
  category: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
  packs: { orderBy: [{ sortOrder: "asc" }, { size: "asc" }], select: { id: true, name: true, size: true } },
  buildings: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } },
} satisfies Prisma.ItemInclude;

/** Replace the stored file name with a short token the frontend puts in the photo URL (changes with each new photo). */
function shape<T extends { imagePath?: string | null }>({ imagePath, ...item }: T) {
  return { ...item, image: imagePath ? path.parse(imagePath).name.split("-").pop()! : null };
}

/** Item with the quantity and reorder level of one building flattened in, as the frontend expects. */
async function withStock<T extends { id: string; imagePath?: string | null }>(item: T, buildingId: string) {
  return { ...shape(item), ...(await stockOf(prisma, item.id, buildingId)) };
}

function removePhoto(fileName: string | null | undefined) {
  if (fileName) fs.rm(path.join(photoDir, path.basename(fileName)), { force: true }, () => {});
}

function itemWhere(params: {
  search?: string;
  categoryId?: string;
  supplierId?: string;
  active?: string;
}): Prisma.ItemWhereInput {
  const where: Prisma.ItemWhereInput = {};
  if (params.active !== "all") where.active = params.active !== "false";
  if (params.search?.trim()) {
    // Every word must match somewhere (name, SKU, barcode, description, category or supplier), in
    // any order and as part of a word: "cola zero", "zero can" and "coc 330" all find
    // "Coca-Cola Zero 330ml can"; "dairy yeo" finds Yeo Valley in Dairy.
    const words = params.search
      .toLowerCase()
      .split(/[\s\-_/,.]+/)
      .filter(Boolean)
      .slice(0, 6);
    where.AND = words.map((w) => ({
      OR: [
        { name: { contains: w, mode: "insensitive" as const } },
        { sku: { contains: w, mode: "insensitive" as const } },
        { barcode: { contains: w, mode: "insensitive" as const } },
        { description: { contains: w, mode: "insensitive" as const } },
        { category: { name: { contains: w, mode: "insensitive" as const } } },
        { supplier: { name: { contains: w, mode: "insensitive" as const } } },
      ],
    }));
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
    AND: [shownIn(bid(req))],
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
  const items = rows.map(({ item, quantity, reorderLevel }) => ({ ...shape(item), quantity, reorderLevel }));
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
  if (!item) throw new HttpError(404, `No item with barcode or SKU "${code}"`);
  const found = await withStock(item, bid(req));
  const offered = await prisma.item.count({ where: { id: item.id, ...availableIn(bid(req)) } });
  if (!offered && found.quantity === 0) throw new HttpError(404, `${item.name} isn't available at ${req.building!.name}`);
  res.json({ item: found });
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
  // Buildings the item is offered in; empty or null means every building, including future ones.
  buildingIds: z.array(z.string().min(1)).max(100).nullish(),
  // Replaces all pack sizes of the item when given.
  packs: z
    .array(z.object({ name: z.string().trim().min(1, "Give each pack a name").max(40), size: num.positive("Pack size must be more than 0") }))
    .max(10)
    .optional(),
});

const packRows = (packs: { name: string; size: number }[]) => packs.map((p, i) => ({ name: p.name, size: p.size, sortOrder: i }));

/** Availability fields for a create or update; checks every building exists. */
async function availability(tx: Prisma.TransactionClient, buildingIds: string[] | null | undefined) {
  const ids = [...new Set(buildingIds ?? [])];
  if (ids.length && (await tx.building.count({ where: { id: { in: ids } } })) !== ids.length) throw badRequest("Unknown building");
  return { allBuildings: ids.length === 0, buildings: { set: ids.map((id) => ({ id })) } };
}

itemsRouter.post("/", requireRole("MANAGER"), async (req, res) => {
  const body = itemSchema.extend({ quantity: num.min(0).default(0) }).parse(req.body);
  const { quantity, reorderLevel, packs, buildingIds, ...data } = body;
  const buildingId = bid(req);
  const item = await prisma.$transaction(async (tx) => {
    const { allBuildings, buildings } = await availability(tx, buildingIds);
    const created = await tx.item.create({
      data: {
        ...data,
        sku: data.sku ?? (await nextSku(tx)),
        allBuildings,
        buildings: { connect: buildings.set },
        packs: packs?.length ? { create: packRows(packs) } : undefined,
      },
    });
    // Same reorder level everywhere to start with; each building can change its own later.
    await ensureStocks(tx, [created.id], reorderLevel);
    // Opening stock only goes into this building when the item is offered here.
    if (quantity > 0 && (allBuildings || buildings.set.some((b) => b.id === buildingId))) {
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
  await audit(req, {
    action: "item.create",
    summary: `Added item ${item.name} (${item.sku}) at £${Number(item.costPrice).toFixed(2)} per ${item.unit}${quantity > 0 ? `, opening stock ${quantity}` : ""}`,
    entity: "item",
    entityId: item.id,
  });
  res.status(201).json({ item: await withStock(item, buildingId) });
});

itemsRouter.patch("/:id", requireRole("MANAGER"), async (req, res) => {
  const { reorderLevel, packs, buildingIds, ...data } = onlySent(itemSchema.partial().parse(req.body), req.body);
  if (data.sku === null) delete data.sku; // SKU cannot be cleared
  const id = param(req, "id");
  const before = await prisma.item.findUnique({ where: { id }, include: { packs: true, buildings: { select: { id: true } } } });
  if (!before) throw notFound("Item");
  const beforeReorder = reorderLevel !== undefined ? (await stockOf(prisma, id, bid(req))).reorderLevel : undefined;
  const item = await prisma.$transaction(async (tx) => {
    const updated = await tx.item.update({
      where: { id },
      data: {
        ...(data as Prisma.ItemUncheckedUpdateInput),
        ...(packs ? { packs: { deleteMany: {}, create: packRows(packs) } } : {}),
        ...(buildingIds !== undefined ? await availability(tx, buildingIds) : {}),
      },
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

  const diff: Record<string, { from: unknown; to: unknown }> = changes(before, item, [
    "name", "sku", "barcode", "description", "unit", "categoryId", "supplierId", "costPrice", "active", "allBuildings",
  ]);
  if (reorderLevel !== undefined && Number(beforeReorder) !== reorderLevel) diff.reorderLevel = { from: Number(beforeReorder), to: reorderLevel };
  const packText = (list: { name: string; size: unknown }[]) => list.map((p) => `${p.name}=${Number(p.size)}`).sort().join(", ");
  if (packs && packText(before.packs) !== packText(packs)) diff.packs = { from: packText(before.packs), to: packText(packs) };
  if (buildingIds !== undefined) {
    const was = before.allBuildings ? "All" : before.buildings.map((b) => b.id).sort().join(",");
    const now = item.allBuildings ? "All" : [...new Set(buildingIds ?? [])].sort().join(",");
    if (was !== now) diff.availability = { from: was, to: now };
  }
  // Names, not ids, in the log.
  for (const [field, model] of [["categoryId", "category"], ["supplierId", "supplier"]] as const) {
    const d = diff[field];
    if (!d) continue;
    const ids = [d.from, d.to].filter((v): v is string => typeof v === "string");
    const rows = model === "category"
      ? await prisma.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : await prisma.supplier.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    const name = (v: unknown) => rows.find((r) => r.id === v)?.name ?? null;
    delete diff[field];
    diff[model] = { from: name(d.from), to: name(d.to) };
  }
  if (Object.keys(diff).length) {
    const price = diff.costPrice ? ` (cost £${Number(before.costPrice).toFixed(2)} → £${Number(item.costPrice).toFixed(2)})` : "";
    await audit(req, {
      action: diff.costPrice ? "item.price" : diff.active ? (item.active ? "item.restore" : "item.archive") : "item.update",
      summary: `Updated item ${item.name}: ${fieldList(Object.keys(diff))}${price}`,
      entity: "item",
      entityId: id,
      details: { changes: diff },
    });
  }
  res.json({ item: await withStock(item, bid(req)) });
});

itemsRouter.delete("/:id", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const movements = await prisma.stockMovement.count({ where: { itemId: id } });
  if (movements > 0) {
    // Keep history intact: archive instead of deleting.
    const archived = await prisma.item.update({ where: { id }, data: { active: false } });
    await audit(req, { action: "item.archive", summary: `Archived item ${archived.name} (${archived.sku})`, entity: "item", entityId: id });
    return res.json({ ok: true, archived: true });
  }
  const deleted = await prisma.item.delete({ where: { id } });
  removePhoto(deleted.imagePath);
  await audit(req, { action: "item.delete", summary: `Deleted item ${deleted.name} (${deleted.sku})`, entity: "item", entityId: id });
  res.json({ ok: true, archived: false });
});

/** Item photo. The URL carries the photo token, so browsers can keep it for a long time. */
itemsRouter.get("/:id/image", async (req, res) => {
  const item = await prisma.item.findUnique({ where: { id: param(req, "id") }, select: { imagePath: true } });
  if (!item?.imagePath) throw notFound("Photo");
  const file = path.join(photoDir, path.basename(item.imagePath));
  if (!fs.existsSync(file)) throw notFound("Photo");
  res.set("Cache-Control", "private, max-age=31536000, immutable");
  res.sendFile(file);
});

itemsRouter.post("/:id/image", requireRole("MANAGER"), imageUpload.single("image"), async (req, res) => {
  if (!req.file) throw badRequest("Please attach a photo");
  const id = param(req, "id");
  const existing = await prisma.item.findUnique({ where: { id }, select: { imagePath: true } });
  if (!existing) throw notFound("Item");
  let photo: Buffer;
  try {
    // Square-ish thumbnails are all the app needs; keeps phones fast on a big catalogue.
    photo = await sharp(req.file.buffer).rotate().resize({ width: 800, height: 800, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    throw badRequest("That image could not be read. Please upload a JPG or PNG photo.");
  }
  const fileName = `${id}-${crypto.randomBytes(5).toString("hex")}.jpg`;
  await fs.promises.writeFile(path.join(photoDir, fileName), photo);
  const item = await prisma.item.update({ where: { id }, data: { imagePath: fileName }, include: itemInclude });
  removePhoto(existing.imagePath);
  await audit(req, { action: "item.photo", summary: `${existing.imagePath ? "Replaced" : "Added"} the photo of ${item.name}`, entity: "item", entityId: id });
  res.json({ item: await withStock(item, bid(req)) });
});

itemsRouter.delete("/:id/image", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const existing = await prisma.item.findUnique({ where: { id }, select: { imagePath: true } });
  if (!existing) throw notFound("Item");
  const item = await prisma.item.update({ where: { id }, data: { imagePath: null }, include: itemInclude });
  removePhoto(existing.imagePath);
  await audit(req, { action: "item.photo", summary: `Removed the photo of ${item.name}`, entity: "item", entityId: id });
  res.json({ item: await withStock(item, bid(req)) });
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
  let name = "";
  let was = 0;
  const movement = await prisma.$transaction(async (tx) => {
    const item = await tx.item.findUnique({ where: { id } });
    if (!item) throw notFound("Item");
    const { quantity } = await stockOf(tx, id, bid(req));
    const delta = body.newQuantity !== undefined ? round3(body.newQuantity - quantity) : body.delta!;
    if (delta === 0) throw badRequest("Quantity is unchanged");
    name = item.name;
    was = quantity;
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
  await audit(req, {
    action: "stock.adjust",
    summary: `Adjusted ${name} from ${was} to ${Number(movement.quantityAfter)}: ${body.reason}`,
    entity: "item",
    entityId: id,
    details: { from: was, to: movement.quantityAfter, reason: body.reason },
  });
  res.json({ movement });
});
