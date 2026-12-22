import fs from "node:fs";
import path from "node:path";
import { Router, type Request } from "express";
import sharp from "sharp";
import { z } from "zod";
import { config } from "../config.js";
import { prisma, Prisma } from "../db.js";
import { badRequest, forbidden, notFound, onlySent, param, q, qDate, qInt } from "../lib/http.js";
import { imageUpload as upload } from "../lib/upload.js";
import { applyMovement, round2 } from "../lib/stock.js";
import { requireRole } from "../middleware/auth.js";
import { assertBuildingAccess, bid } from "../middleware/building.js";
import { recognizeText } from "../services/ocr.js";
import { AUTO_MATCH_THRESHOLD, parseInvoiceText, rankMatches } from "../services/invoiceParser.js";

/*
 * Deliveries. Managers do everything. Staff (the employee app) can scan invoices, edit their own
 * drafts and send them for approval; only a manager adds a delivery to stock.
 */
export const stockEntriesRouter = Router();

const isStaff = (req: Request) => req.user!.role === "STAFF";

/** Staff may only open their own deliveries. */
function assertCanSee(req: Request, entry: { buildingId: string; createdById: string | null }) {
  assertBuildingAccess(req, entry.buildingId);
  if (isStaff(req) && entry.createdById !== req.user!.id) throw notFound("Stock entry");
}

/** Staff may only change their own drafts until they have sent them. */
function assertCanEdit(req: Request, entry: { buildingId: string; createdById: string | null; status: string; submittedAt: Date | null }) {
  assertCanSee(req, entry);
  if (entry.status === "POSTED") throw badRequest("A posted delivery can no longer be edited");
  if (isStaff(req) && entry.submittedAt) throw forbidden("This delivery has been sent for approval and can no longer be changed");
}

const invoiceDir = path.join(config.uploadDir, "invoices");
fs.mkdirSync(invoiceDir, { recursive: true });

const detailInclude = {
  building: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  lines: {
    orderBy: { id: "asc" },
    include: { item: { select: { id: true, name: true, sku: true, unit: true, costPrice: true } } },
  },
} satisfies Prisma.StockEntryInclude;

stockEntriesRouter.get("/", async (req, res) => {
  const page = qInt(req, "page", 1);
  const pageSize = qInt(req, "pageSize", 30, 200);
  const where: Prisma.StockEntryWhereInput = { buildingId: bid(req) };
  if (isStaff(req) || q(req, "mine") === "true") where.createdById = req.user!.id;
  const status = q(req, "status");
  if (status === "DRAFT" || status === "POSTED") where.status = status;
  else if (status === "WAITING") Object.assign(where, { status: "DRAFT", submittedAt: { not: null } });
  const supplierId = q(req, "supplierId");
  if (supplierId) where.supplierId = supplierId;
  const from = qDate(req, "from");
  const to = qDate(req, "to", true);
  if (from || to) where.createdAt = { gte: from, lte: to };
  const search = q(req, "q");
  if (search) {
    where.OR = [
      { invoiceNumber: { contains: search, mode: "insensitive" } },
      { supplier: { name: { contains: search, mode: "insensitive" } } },
      { notes: { contains: search, mode: "insensitive" } },
    ];
  }
  const [entries, total] = await Promise.all([
    prisma.stockEntry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        supplier: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        _count: { select: { lines: true } },
      },
    }),
    prisma.stockEntry.count({ where }),
  ]);
  res.json({ entries, total, page, pageSize });
});

async function matchableItems() {
  return prisma.item.findMany({
    where: { active: true },
    select: { id: true, name: true, sku: true, barcode: true },
  });
}

/** Previously confirmed description -> item mappings, so repeat invoices match automatically. */
async function learnedMatches(descriptions: string[]) {
  if (descriptions.length === 0) return new Map<string, string>();
  const rows = await prisma.stockEntryLine.findMany({
    where: {
      itemId: { not: null },
      stockEntry: { status: "POSTED" },
      OR: descriptions.map((d) => ({ description: { equals: d, mode: "insensitive" as const } })),
    },
    orderBy: { stockEntry: { postedAt: "desc" } },
    select: { description: true, itemId: true },
  });
  const map = new Map<string, string>();
  for (const r of rows) {
    const key = r.description!.toLowerCase();
    if (!map.has(key)) map.set(key, r.itemId!);
  }
  return map;
}

stockEntriesRouter.get("/:id", async (req, res) => {
  const entry = await prisma.stockEntry.findUnique({ where: { id: param(req, "id") }, include: detailInclude });
  if (!entry) throw notFound("Stock entry");
  assertCanSee(req, entry);
  // Suggest items for unmatched draft lines.
  const suggestions: Record<string, { id: string; name: string; sku: string; score: number }[]> = {};
  const unmatched = entry.status === "DRAFT" ? entry.lines.filter((l) => !l.itemId && l.description) : [];
  if (unmatched.length) {
    const items = await matchableItems();
    for (const l of unmatched) {
      suggestions[l.id] = rankMatches(l.description!, items).map((m) => ({
        id: m.item.id,
        name: m.item.name,
        sku: m.item.sku,
        score: m.score,
      }));
    }
  }
  res.json({ entry: { ...entry, imagePath: undefined, hasImage: Boolean(entry.imagePath) }, suggestions });
});

stockEntriesRouter.get("/:id/image", async (req, res) => {
  const entry = await prisma.stockEntry.findUnique({ where: { id: param(req, "id") }, select: { imagePath: true, buildingId: true, createdById: true } });
  if (!entry?.imagePath) throw notFound("Image");
  assertCanSee(req, entry);
  const file = path.join(invoiceDir, path.basename(entry.imagePath));
  if (!fs.existsSync(file)) throw notFound("Image");
  res.sendFile(file);
});

const optStr = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));

const lineSchema = z.object({
  itemId: optStr,
  description: optStr,
  quantity: z.coerce.number().min(0),
  unitCost: z.coerce.number().min(0).default(0),
});

const entrySchema = z.object({
  supplierId: optStr,
  invoiceNumber: optStr,
  // Date-only values are stored at midday UTC so they show as the same day in every time zone.
  invoiceDate: optStr.transform((v) => (v ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : v) : null)),
  notes: optStr,
  lines: z.array(lineSchema).default([]),
  post: z.boolean().optional(),
  updateCosts: z.boolean().optional(),
  /** Employee app: send the draft to a manager for approval. */
  submit: z.boolean().optional(),
});

const totalOf = (lines: { quantity: number; unitCost: number }[]) =>
  round2(lines.reduce((s, l) => s + l.quantity * l.unitCost, 0));

async function postEntry(tx: Prisma.TransactionClient, id: string, userId: string, updateCosts = true) {
  const entry = await tx.stockEntry.findUnique({ where: { id }, include: { lines: true } });
  if (!entry) throw notFound("Stock entry");
  if (entry.status === "POSTED") throw badRequest("This delivery has already been added to stock");
  const lines = entry.lines.filter((l) => Number(l.quantity) > 0);
  if (lines.length === 0) throw badRequest("Add at least one line with a quantity");
  const unmatched = lines.filter((l) => !l.itemId);
  if (unmatched.length) {
    throw badRequest(
      `Choose a stock item for: ${unmatched.map((l) => l.description || "(blank line)").slice(0, 5).join(", ")}`,
    );
  }
  for (const l of lines) {
    const unitCost = Number(l.unitCost);
    await applyMovement(tx, {
      itemId: l.itemId!,
      buildingId: entry.buildingId,
      type: "IN",
      delta: Number(l.quantity),
      unitCost,
      userId,
      reason: "Stock received",
      reference: entry.invoiceNumber ?? undefined,
      stockEntryId: entry.id,
    });
    const update: Prisma.ItemUncheckedUpdateInput = {};
    if (updateCosts && unitCost > 0) update.costPrice = unitCost;
    if (entry.supplierId) {
      const item = await tx.item.findUnique({ where: { id: l.itemId! }, select: { supplierId: true } });
      if (!item?.supplierId) update.supplierId = entry.supplierId;
    }
    if (Object.keys(update).length) await tx.item.update({ where: { id: l.itemId! }, data: update });
  }
  return tx.stockEntry.update({
    where: { id },
    data: { status: "POSTED", postedAt: new Date() },
  });
}

stockEntriesRouter.post("/", requireRole("MANAGER"), async (req, res) => {
  const body = entrySchema.parse(req.body);
  const entry = await prisma.$transaction(async (tx) => {
    const created = await tx.stockEntry.create({
      data: {
        buildingId: bid(req),
        supplierId: body.supplierId,
        invoiceNumber: body.invoiceNumber,
        invoiceDate: body.invoiceDate,
        notes: body.notes,
        source: "MANUAL",
        createdById: req.user!.id,
        total: totalOf(body.lines),
        lines: { create: body.lines },
      },
    });
    if (body.post) await postEntry(tx, created.id, req.user!.id, body.updateCosts ?? true);
    return tx.stockEntry.findUniqueOrThrow({ where: { id: created.id }, include: detailInclude });
  });
  res.status(201).json({ entry });
});

stockEntriesRouter.patch("/:id", async (req, res) => {
  const id = param(req, "id");
  const body = onlySent(entrySchema.partial().parse(req.body), req.body);
  const entry = await prisma.$transaction(async (tx) => {
    const existing = await tx.stockEntry.findUnique({ where: { id } });
    if (!existing) throw notFound("Stock entry");
    assertCanEdit(req, existing);
    if (body.post && isStaff(req)) throw forbidden("A manager adds deliveries to stock. Send it for approval instead.");
    if (body.submit && !body.lines?.length && !(await tx.stockEntryLine.count({ where: { stockEntryId: id } }))) {
      throw badRequest("Add at least one item before sending");
    }
    await tx.stockEntry.update({
      where: { id },
      data: {
        supplierId: body.supplierId,
        invoiceNumber: body.invoiceNumber,
        invoiceDate: body.invoiceDate,
        notes: body.notes,
        ...(body.submit ? { submittedAt: new Date() } : {}),
        ...(body.lines
          ? { total: totalOf(body.lines), lines: { deleteMany: {}, create: body.lines } }
          : {}),
      },
    });
    if (body.post) await postEntry(tx, id, req.user!.id, body.updateCosts ?? true);
    return tx.stockEntry.findUniqueOrThrow({ where: { id }, include: detailInclude });
  });
  res.json({ entry });
});

stockEntriesRouter.post("/:id/post", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const updateCosts = req.body?.updateCosts !== false;
  const existing = await prisma.stockEntry.findUnique({ where: { id }, select: { buildingId: true } });
  if (!existing) throw notFound("Stock entry");
  assertBuildingAccess(req, existing.buildingId);
  await prisma.$transaction((tx) => postEntry(tx, id, req.user!.id, updateCosts));
  const entry = await prisma.stockEntry.findUniqueOrThrow({ where: { id }, include: detailInclude });
  res.json({ entry });
});

stockEntriesRouter.delete("/:id", async (req, res) => {
  const id = param(req, "id");
  const entry = await prisma.stockEntry.findUnique({ where: { id } });
  if (!entry) throw notFound("Stock entry");
  if (entry.status === "POSTED") throw badRequest("A posted delivery cannot be deleted");
  assertCanEdit(req, entry);
  await prisma.stockEntry.delete({ where: { id } });
  if (entry.imagePath) fs.rm(path.join(invoiceDir, path.basename(entry.imagePath)), { force: true }, () => {});
  res.json({ ok: true });
});

/** Upload an invoice photo: OCR it and create a draft delivery for review. */
stockEntriesRouter.post("/scan", upload.single("image"), async (req, res) => {
  if (!req.file) throw badRequest("Please attach a photo of the invoice");

  let stored: Buffer;
  try {
    stored = await sharp(req.file.buffer).rotate().resize({ width: 2400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    throw badRequest("That image could not be read. Please upload a JPG or PNG photo.");
  }

  const { text, confidence } = await recognizeText(stored);
  const suppliers = await prisma.supplier.findMany({ select: { id: true, name: true } });
  const parsed = parseInvoiceText(text, suppliers);

  const items = await matchableItems();
  const learned = await learnedMatches(parsed.lines.map((l) => l.description));
  const lines = parsed.lines.map((l) => {
    const learnedId = learned.get(l.description.toLowerCase());
    const best = learnedId ? null : rankMatches(l.description, items, 1)[0];
    const itemId = learnedId ?? (best && best.score >= AUTO_MATCH_THRESHOLD ? best.item.id : null);
    return { description: l.description, quantity: l.quantity, unitCost: l.unitCost, itemId };
  });

  const notes = [
    !parsed.supplierId && parsed.supplierGuess ? `Supplier on invoice: ${parsed.supplierGuess}` : null,
    parsed.total !== null ? `Invoice total read as ${parsed.total.toFixed(2)}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const entry = await prisma.stockEntry.create({
    data: {
      buildingId: bid(req),
      source: "INVOICE_SCAN",
      supplierId: parsed.supplierId,
      invoiceNumber: parsed.invoiceNumber,
      invoiceDate: parsed.invoiceDate,
      ocrText: text,
      notes: notes || null,
      createdById: req.user!.id,
      total: totalOf(lines),
      lines: { create: lines },
    },
  });
  const fileName = `${entry.id}.jpg`;
  await fs.promises.writeFile(path.join(invoiceDir, fileName), stored);
  await prisma.stockEntry.update({ where: { id: entry.id }, data: { imagePath: fileName } });

  res.status(201).json({
    entryId: entry.id,
    linesFound: lines.length,
    matched: lines.filter((l) => l.itemId).length,
    confidence: Math.round(confidence),
  });
});
