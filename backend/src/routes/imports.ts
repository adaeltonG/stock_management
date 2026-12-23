import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma, Prisma } from "../db.js";
import { badRequest } from "../lib/http.js";
import { applyMovement, ensureStocks, nextSku, round3 } from "../lib/stock.js";
import { requireRole } from "../middleware/auth.js";
import { audit } from "../lib/audit.js";
import { bid } from "../middleware/building.js";
import {
  FIELD_LABELS,
  IMPORT_FIELDS,
  buildTemplate,
  detectMapping,
  normalizeRow,
  readCsv,
  readExcel,
  readGoogleSheet,
  type ImportRow,
  type RawTable,
} from "../services/importParser.js";

export const importsRouter = Router();
importsRouter.use(requireRole("MANAGER"));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const MAX_ROWS = 10_000;

importsRouter.get("/template", async (_req, res) => {
  const buf = await buildTemplate();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", 'attachment; filename="stock-items-template.xlsx"');
  res.send(buf);
});

/** Step 1: read a file or Google Sheet and return its raw columns plus a suggested column mapping. */
importsRouter.post("/read", upload.single("file"), async (req, res) => {
  let table: RawTable;
  if (req.file) {
    const name = req.file.originalname.toLowerCase();
    if (name.endsWith(".xlsx")) table = await readExcel(req.file.buffer);
    else if (name.endsWith(".csv") || name.endsWith(".txt")) table = readCsv(req.file.buffer.toString("utf8"));
    else if (name.endsWith(".xls")) throw badRequest("Old .xls files aren't supported. In Excel use File → Save As → .xlsx");
    else throw badRequest("Please upload an .xlsx or .csv file");
  } else if (typeof req.body?.sheetUrl === "string" && req.body.sheetUrl.trim()) {
    table = await readGoogleSheet(req.body.sheetUrl);
  } else {
    throw badRequest("Upload a file or paste a Google Sheets link");
  }
  if (table.rows.length === 0) throw badRequest("No data rows found under the header row");
  if (table.rows.length > MAX_ROWS) throw badRequest(`Too many rows (max ${MAX_ROWS} per import)`);
  res.json({
    headers: table.headers,
    rows: table.rows,
    mapping: detectMapping(table.headers),
    fields: IMPORT_FIELDS.map((f) => ({ key: f, label: FIELD_LABELS[f], required: f === "name" })),
  });
});

const commitSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(MAX_ROWS),
  updateQuantities: z.boolean().default(false),
  dryRun: z.boolean().default(true),
});

type RowResult = {
  row: number;
  name: string;
  action: "create" | "update" | "skip";
  errors: string[];
  quantityChange?: number;
};

/** Step 2: validate (dryRun) or apply rows that have already been mapped to our fields. */
importsRouter.post("/commit", async (req, res) => {
  const body = commitSchema.parse(req.body);
  const normalized = body.rows.map((cells) => normalizeRow(cells));

  // Load existing items once for matching, with their stock in the selected building.
  const buildingId = bid(req);
  const existing = (
    await prisma.item.findMany({
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        stocks: { where: { buildingId }, select: { quantity: true } },
      },
    })
  ).map(({ stocks, ...i }) => ({ ...i, quantity: stocks[0]?.quantity ?? 0 }));
  const bySku = new Map(existing.map((i) => [i.sku.toLowerCase(), i]));
  const byBarcode = new Map(existing.filter((i) => i.barcode).map((i) => [i.barcode!, i]));
  const byName = new Map(existing.map((i) => [i.name.toLowerCase(), i]));

  const seenSku = new Set<string>();
  const seenBarcode = new Set<string>();
  const results: RowResult[] = [];
  const plan: { row: ImportRow; match: (typeof existing)[number] | undefined }[] = [];

  normalized.forEach(({ row, errors }, i) => {
    const match =
      (row.sku && bySku.get(row.sku.toLowerCase())) ||
      (row.barcode && byBarcode.get(row.barcode)) ||
      (!row.sku && row.name ? byName.get(row.name.toLowerCase()) : undefined) ||
      undefined;
    if (row.sku) {
      if (seenSku.has(row.sku.toLowerCase())) errors.push(`SKU ${row.sku} appears more than once in the file`);
      seenSku.add(row.sku.toLowerCase());
    }
    if (row.barcode) {
      if (seenBarcode.has(row.barcode)) errors.push(`Barcode ${row.barcode} appears more than once in the file`);
      seenBarcode.add(row.barcode);
      const owner = byBarcode.get(row.barcode);
      if (owner && match && owner.id !== match.id) errors.push(`Barcode ${row.barcode} already belongs to ${owner.name}`);
      if (owner && !match) errors.push(`Barcode ${row.barcode} already belongs to ${owner.name}`);
    }
    let quantityChange: number | undefined;
    if (row.quantity !== null) {
      if (!match) quantityChange = row.quantity;
      else if (body.updateQuantities) quantityChange = round3(row.quantity - Number(match.quantity));
    }
    results.push({
      row: i + 2, // +1 for header, +1 for 1-based
      name: row.name,
      action: errors.length ? "skip" : match ? "update" : "create",
      errors,
      quantityChange: quantityChange || undefined,
    });
    if (!errors.length) plan.push({ row, match });
  });

  const summary = {
    create: results.filter((r) => r.action === "create").length,
    update: results.filter((r) => r.action === "update").length,
    skip: results.filter((r) => r.action === "skip").length,
  };

  if (body.dryRun) return res.json({ results, summary, applied: false });

  await prisma.$transaction(
    async (tx) => {
      const categories = new Map(
        (await tx.category.findMany()).map((c) => [c.name.toLowerCase(), c.id] as const),
      );
      const suppliers = new Map(
        (await tx.supplier.findMany()).map((s) => [s.name.toLowerCase(), s.id] as const),
      );
      const categoryId = async (name: string | null) => {
        if (!name) return undefined;
        const key = name.toLowerCase();
        if (!categories.has(key)) categories.set(key, (await tx.category.create({ data: { name } })).id);
        return categories.get(key);
      };
      const supplierId = async (name: string | null) => {
        if (!name) return undefined;
        const key = name.toLowerCase();
        if (!suppliers.has(key)) suppliers.set(key, (await tx.supplier.create({ data: { name } })).id);
        return suppliers.get(key);
      };

      for (const { row, match } of plan) {
        const data: Prisma.ItemUncheckedUpdateInput = {
          name: row.name,
          ...(row.barcode ? { barcode: row.barcode } : {}),
          ...(row.description ? { description: row.description } : {}),
          ...(row.unit ? { unit: row.unit } : {}),
          ...(row.costPrice !== null ? { costPrice: row.costPrice } : {}),
          ...(row.category ? { categoryId: await categoryId(row.category) } : {}),
          ...(row.supplier ? { supplierId: await supplierId(row.supplier) } : {}),
        };
        let itemId: string;
        if (match) {
          await tx.item.update({ where: { id: match.id }, data: { ...data, active: true } });
          itemId = match.id;
        } else {
          const created = await tx.item.create({
            data: { ...(data as Prisma.ItemUncheckedCreateInput), sku: row.sku ?? (await nextSku(tx)) },
          });
          itemId = created.id;
          await ensureStocks(tx, [itemId], row.reorderLevel ?? 0);
        }
        // Reorder levels from the sheet apply to the selected building.
        if (row.reorderLevel !== null) {
          await tx.itemStock.upsert({
            where: { itemId_buildingId: { itemId, buildingId } },
            create: { itemId, buildingId, reorderLevel: row.reorderLevel },
            update: { reorderLevel: row.reorderLevel },
          });
        }
        let delta = 0;
        if (row.quantity !== null) {
          if (!match) delta = row.quantity;
          else if (body.updateQuantities) delta = round3(row.quantity - Number(match.quantity));
        }
        if (delta !== 0) {
          await applyMovement(tx, {
            itemId,
            buildingId,
            type: "ADJUSTMENT",
            delta,
            userId: req.user!.id,
            unitCost: row.costPrice,
            reason: match ? "Spreadsheet import (quantity update)" : "Opening stock (spreadsheet import)",
          });
        }
      }
    },
    { timeout: 300_000, maxWait: 10_000 },
  );

  await audit(req, {
    action: "import.items",
    summary: `Imported a spreadsheet: ${summary.create} item${summary.create === 1 ? "" : "s"} added, ${summary.update} updated, ${summary.skip} skipped${body.updateQuantities ? ", quantities updated" : ""}`,
    details: summary,
  });
  res.json({ results, summary, applied: true });
});
