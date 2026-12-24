import fs from "node:fs";
import path from "node:path";
import { Router, type Request } from "express";
import sharp from "sharp";
import { z } from "zod";
import { config } from "../config.js";
import { prisma, Prisma } from "../db.js";
import { badRequest, forbidden, notFound, onlySent, param, q, qDate, qInt } from "../lib/http.js";
import { imageUpload as upload } from "../lib/upload.js";
import { applyMovement, availableIn, round2 } from "../lib/stock.js";
import { requireRole } from "../middleware/auth.js";
import { audit } from "../lib/audit.js";
import { assertBuildingAccess, bid } from "../middleware/building.js";
import { cropToText, recognizeText } from "../services/ocr.js";
import { AUTO_MATCH_THRESHOLD, bestReading, linesCheck, parseInvoiceText, rankMatches } from "../services/invoiceParser.js";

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
    include: {
      item: {
        select: {
          id: true,
          name: true,
          sku: true,
          unit: true,
          costPrice: true,
          imagePath: true,
          packs: { orderBy: [{ sortOrder: "asc" }, { size: "asc" }], select: { id: true, name: true, size: true } },
        },
      },
    },
  },
} satisfies Prisma.StockEntryInclude;

type WithLines = { lines: { item: { imagePath: string | null } | null }[] };
/** Swap each line item's stored photo file name for the short token the frontend uses in the photo URL. */
function shapeEntry<T extends WithLines>(entry: T) {
  return {
    ...entry,
    lines: entry.lines.map((l) => {
      if (!l.item) return l;
      const { imagePath, ...item } = l.item;
      return { ...l, item: { ...item, image: imagePath ? path.parse(imagePath).name.split("-").pop()! : null } };
    }),
  };
}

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
  // The day it arrived: the invoice date, or the day it was entered when the invoice has none.
  const and: Prisma.StockEntryWhereInput[] = [];
  if (from || to) {
    and.push({ OR: [{ invoiceDate: { gte: from, lte: to } }, { invoiceDate: null, createdAt: { gte: from, lte: to } }] });
  }
  const search = q(req, "q")?.trim();
  if (search) {
    const has = { contains: search, mode: "insensitive" as const };
    and.push({
      OR: [
        { invoiceNumber: has },
        { supplier: { name: has } },
        { notes: has },
        // A product on the delivery, as read from the invoice or as the matched stock item.
        { lines: { some: { OR: [{ description: has }, { item: { name: has } }, { item: { sku: has } }] } } },
      ],
    });
  }
  const source = q(req, "source");
  if (source === "INVOICE_SCAN" || source === "MANUAL") where.source = source;
  if (and.length) where.AND = and;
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
  res.json({ entries: entries.map(({ imagePath, ...e }) => ({ ...e, hasImage: Boolean(imagePath) })), total, page, pageSize });
});

async function matchableItems(buildingId: string) {
  return prisma.item.findMany({
    where: { active: true, ...availableIn(buildingId) },
    select: {
      id: true,
      name: true,
      sku: true,
      barcode: true,
      unit: true,
      costPrice: true,
      imagePath: true,
      packs: { orderBy: [{ sortOrder: "asc" }, { size: "asc" }], select: { name: true, size: true } },
    },
  });
}

/**
 * Previously confirmed description -> item mappings, so repeat invoices match automatically.
 * Scanned lines start with the supplier's stock code ("DJ9601 Activit ..."), so the code alone
 * finds the item next time even when the description reads slightly differently.
 */
async function learnedMatches(descriptions: string[], supplierId: string | null) {
  const map = new Map<string, string>();
  if (descriptions.length === 0) return map;
  const codes = [...new Set(descriptions.map(codeOf).filter((c): c is string => c !== null))];
  const rows = await prisma.stockEntryLine.findMany({
    where: {
      itemId: { not: null },
      stockEntry: { status: "POSTED" },
      OR: [
        ...descriptions.map((d) => ({ description: { equals: d, mode: "insensitive" as const } })),
        // Codes belong to a supplier: match them only against that supplier's deliveries when it is known.
        ...codes.map((c) => ({
          description: { startsWith: `${c} `, mode: "insensitive" as const },
          ...(supplierId ? { stockEntry: { status: "POSTED" as const, supplierId } } : {}),
        })),
      ],
    },
    orderBy: { stockEntry: { postedAt: "desc" } },
    select: { description: true, itemId: true },
  });
  for (const r of rows) {
    for (const key of [r.description!.toLowerCase(), `code:${codeOf(r.description!)}`]) if (!map.has(key)) map.set(key, r.itemId!);
  }
  return map;
}
/** The supplier code a scanned description starts with: "DJ9601 Activit ..." or Bidfood's "87276 BORDER ...". */
const codeOf = (description: string) => description.match(/^([A-Z]{1,4}\d[A-Z0-9]{2,10}|\d{5,8}) /)?.[1] ?? null;
const learnedFor = (map: Map<string, string>, description: string) =>
  map.get(description.toLowerCase()) ?? (codeOf(description) ? map.get(`code:${codeOf(description)}`) : undefined);

stockEntriesRouter.get("/:id", async (req, res) => {
  const entry = await prisma.stockEntry.findUnique({ where: { id: param(req, "id") }, include: detailInclude });
  if (!entry) throw notFound("Stock entry");
  assertCanSee(req, entry);
  // Suggest items for unmatched draft lines.
  const suggestions: Record<string, unknown[]> = {};
  const unmatched = entry.status === "DRAFT" ? entry.lines.filter((l) => !l.itemId && l.description) : [];
  if (unmatched.length) {
    const items = await matchableItems(entry.buildingId);
    for (const l of unmatched) {
      // Match on the description without the supplier's stock code in front.
      suggestions[l.id] = rankMatches(l.description!.replace(/^[A-Z]{1,4}\d[A-Z0-9]{2,10} /, ""), items).map(({ item: { imagePath, barcode: _b, ...item }, score }) => ({
        ...item,
        image: imagePath ? path.parse(imagePath).name.split("-").pop()! : null,
        score,
      }));
    }
  }
  res.json({ entry: { ...shapeEntry(entry), imagePath: undefined, hasImage: Boolean(entry.imagePath) }, suggestions });
});

stockEntriesRouter.get("/:id/image", async (req, res) => {
  const entry = await prisma.stockEntry.findUnique({ where: { id: param(req, "id") }, select: { imagePath: true, buildingId: true, createdById: true } });
  if (!entry?.imagePath) throw notFound("Image");
  assertCanSee(req, entry);
  const file = path.join(invoiceDir, path.basename(entry.imagePath));
  if (!fs.existsSync(file)) throw notFound("Image");
  // A delivery's photo never changes once taken, so the browser can keep it.
  res.set("Cache-Control", "private, max-age=86400");
  if (q(req, "size") === "thumb") {
    // Small copy for lists: the full photo is ~2400px.
    const thumb = await sharp(file, { failOn: "none" }).resize({ width: 240, height: 320, fit: "inside" }).jpeg({ quality: 75 }).toBuffer();
    res.type("jpeg").send(thumb);
    return;
  }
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
  /** Units in one pack (1 = singles). */
  packSize: z.coerce.number().positive().max(100000).default(1),
});

const entrySchema = z.object({
  supplierId: optStr,
  invoiceNumber: optStr,
  // Date-only values are stored at midday UTC so they show as the same day in every time zone.
  invoiceDate: optStr.transform((v) => (v ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00Z` : v) : null)),
  notes: optStr,
  /** VAT on the invoice; delivery prices are before VAT. Blank clears it. */
  invoiceVat: z.preprocess((v) => (v === "" ? null : v), z.coerce.number().min(0).max(10_000_000).nullish()),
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
    // Lines are in packs as on the invoice; stock and the item's cost are per single unit.
    const packSize = Number(l.packSize) || 1;
    const unitCost = round2(Number(l.unitCost) / packSize);
    await applyMovement(tx, {
      itemId: l.itemId!,
      buildingId: entry.buildingId,
      type: "IN",
      delta: Number(l.quantity) * packSize,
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

/** "Bidfood invoice 48810240 (10 lines, £4,201.61)" for the audit log. */
function deliveryLabel(e: { supplier?: { name: string } | null; invoiceNumber?: string | null; total?: unknown; lines?: unknown[] }) {
  const who = e.supplier?.name ?? "Delivery";
  const inv = e.invoiceNumber ? ` invoice ${e.invoiceNumber}` : "";
  const size = e.lines ? ` (${e.lines.length} line${e.lines.length === 1 ? "" : "s"}, £${Number(e.total ?? 0).toFixed(2)})` : "";
  return `${who}${inv}${size}`;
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
        invoiceVat: body.invoiceVat ?? null,
        source: "MANUAL",
        createdById: req.user!.id,
        total: totalOf(body.lines),
        lines: { create: body.lines },
      },
    });
    if (body.post) await postEntry(tx, created.id, req.user!.id, body.updateCosts ?? true);
    return tx.stockEntry.findUniqueOrThrow({ where: { id: created.id }, include: detailInclude });
  });
  await audit(req, {
    action: body.post ? "delivery.post" : "delivery.create",
    summary: `${body.post ? "Entered and added to stock" : "Entered draft"}: ${deliveryLabel(entry)}`,
    entity: "delivery",
    entityId: entry.id,
  });
  res.status(201).json({ entry: shapeEntry(entry) });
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
        invoiceVat: body.invoiceVat,
        ...(body.submit ? { submittedAt: new Date() } : {}),
        ...(body.lines
          ? { total: totalOf(body.lines), lines: { deleteMany: {}, create: body.lines } }
          : {}),
      },
    });
    if (body.post) await postEntry(tx, id, req.user!.id, body.updateCosts ?? true);
    return tx.stockEntry.findUniqueOrThrow({ where: { id }, include: detailInclude });
  });
  if (body.post || body.submit) {
    await audit(req, {
      action: body.post ? "delivery.post" : "delivery.submit",
      summary: `${body.post ? "Added to stock" : "Sent for approval"}: ${deliveryLabel(entry)}`,
      entity: "delivery",
      entityId: id,
    });
  }
  res.json({ entry: shapeEntry(entry) });
});

stockEntriesRouter.post("/:id/post", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const updateCosts = req.body?.updateCosts !== false;
  const existing = await prisma.stockEntry.findUnique({ where: { id }, select: { buildingId: true } });
  if (!existing) throw notFound("Stock entry");
  assertBuildingAccess(req, existing.buildingId);
  await prisma.$transaction((tx) => postEntry(tx, id, req.user!.id, updateCosts));
  const entry = await prisma.stockEntry.findUniqueOrThrow({ where: { id }, include: detailInclude });
  await audit(req, { action: "delivery.post", summary: `Added to stock: ${deliveryLabel(entry)}`, entity: "delivery", entityId: id });
  res.json({ entry: shapeEntry(entry) });
});

stockEntriesRouter.delete("/:id", async (req, res) => {
  const id = param(req, "id");
  const entry = await prisma.stockEntry.findUnique({ where: { id }, include: { supplier: { select: { name: true } }, lines: { select: { id: true } } } });
  if (!entry) throw notFound("Stock entry");
  if (entry.status === "POSTED") throw badRequest("A posted delivery cannot be deleted");
  assertCanEdit(req, entry);
  await prisma.stockEntry.delete({ where: { id } });
  await audit(req, { action: "delivery.delete", summary: `Deleted draft: ${deliveryLabel(entry)}`, entity: "delivery", entityId: id });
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

  // Read the photo. If the invoice only fills part of it, zoom in on the text and read again; if
  // the lines still don't add up to a printed total, read once more with shadows evened out.
  // Combine the readings line by line.
  const suppliers = await prisma.supplier.findMany({ select: { id: true, name: true } });
  const first = await recognizeText(stored, "standard");
  let reading = { ...first, parsed: parseInvoiceText(first.text, suppliers) };
  const good = (r: typeof reading) => Boolean(linesCheck(r.parsed).matches) && r.parsed.lines.length > 0 && r.parsed.lines.every((l) => l.checked);
  const consider = async (image: Buffer, mode: "standard" | "flat") => {
    const next = await recognizeText(image, mode);
    const parsed = parseInvoiceText(next.text, suppliers);
    const best = bestReading(reading.parsed, parsed);
    // Lines can come from both readings now, so keep both texts for the "text read" view.
    reading = {
      text: `${reading.text}\n\n--- read again ---\n\n${next.text}`,
      confidence: Math.max(reading.confidence, next.confidence),
      textArea: reading.textArea,
      parsed: { ...best, supplierId: reading.parsed.supplierId ?? parsed.supplierId },
    };
  };
  const zoomed = await cropToText(stored, first.textArea);
  if (zoomed && !good(reading)) await consider(zoomed, "standard");
  if (!good(reading)) await consider(zoomed ?? stored, "flat");
  const { parsed, text, confidence } = reading;

  const items = await matchableItems(bid(req));
  const learned = await learnedMatches(
    parsed.lines.map((l) => (l.code ? `${l.code} ${l.description}` : l.description)),
    parsed.supplierId,
  );
  const lines = parsed.lines.map((l) => {
    const description = l.code ? `${l.code} ${l.description}` : l.description;
    const learnedId = learnedFor(learned, description);
    const best = learnedId ? null : rankMatches(l.description, items, 1)[0];
    const itemId = learnedId ?? (best && best.score >= AUTO_MATCH_THRESHOLD ? best.item.id : null);
    // "12x330ml" on the invoice: the quantity is in cases of 12, unless the item itself is counted in cases.
    const item = items.find((i) => i.id === itemId);
    // A pack of that size on the item itself settles it: Vita Coco is counted in cartons and comes in a "Case 12".
    const hasThatPack = item?.packs.some((p) => Number(p.size) === l.packSize);
    const countedInPacks = item && !hasThatPack && /^(case|box|pack|tray|crate|outer)s?$/i.test(item.unit);
    const packSize = l.packSize && !countedInPacks ? l.packSize : 1;
    // A delivery note has no prices: start from what the item costs now, for the reviewer to check.
    const unitCost = l.unitCost > 0 || !item ? l.unitCost : Math.round(Number(item.costPrice) * packSize * 100) / 100;
    return { description, quantity: l.quantity, unitCost, packSize, itemId, flagged: !l.checked };
  });

  const notes = !parsed.supplierId && parsed.supplierGuess ? `Supplier on invoice: ${parsed.supplierGuess}` : null;

  const entry = await prisma.stockEntry.create({
    data: {
      buildingId: bid(req),
      source: "INVOICE_SCAN",
      supplierId: parsed.supplierId,
      invoiceNumber: parsed.invoiceNumber,
      invoiceDate: parsed.invoiceDate,
      ocrText: text,
      invoiceNet: parsed.netTotal,
      invoiceVat: parsed.vatTotal,
      invoiceTotal: parsed.total,
      notes,
      createdById: req.user!.id,
      total: totalOf(lines),
      lines: { create: lines },
    },
  });
  const fileName = `${entry.id}.jpg`;
  await fs.promises.writeFile(path.join(invoiceDir, fileName), stored);
  await prisma.stockEntry.update({ where: { id: entry.id }, data: { imagePath: fileName } });
  await audit(req, {
    action: "delivery.scan",
    summary: `Scanned an invoice photo: ${lines.length} line${lines.length === 1 ? "" : "s"} read, £${Number(totalOf(lines)).toFixed(2)}`,
    entity: "delivery",
    entityId: entry.id,
  });

  res.status(201).json({
    entryId: entry.id,
    linesFound: lines.length,
    matched: lines.filter((l) => l.itemId).length,
    confidence: Math.round(confidence),
  });
});
