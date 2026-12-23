import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { onlySent, param } from "../lib/http.js";
import { requireRole } from "../middleware/auth.js";
import { audit, changes, fieldList } from "../lib/audit.js";

/** Categories and suppliers: everyone can read, managers can change. */
export const categoriesRouter = Router();

categoriesRouter.get("/", async (_req, res) => {
  const categories = await prisma.category.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { items: true } } },
  });
  res.json({ categories });
});

const categorySchema = z.object({ name: z.string().trim().min(1, "Name is required") });

categoriesRouter.post("/", requireRole("MANAGER"), async (req, res) => {
  const category = await prisma.category.create({ data: categorySchema.parse(req.body) });
  await audit(req, { action: "category.create", summary: `Added category ${category.name}`, entity: "category", entityId: category.id, buildingId: null });
  res.status(201).json({ category });
});

categoriesRouter.patch("/:id", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const before = await prisma.category.findUnique({ where: { id } });
  const category = await prisma.category.update({ where: { id }, data: categorySchema.parse(req.body) });
  if (before && before.name !== category.name) {
    await audit(req, { action: "category.update", summary: `Renamed category ${before.name} to ${category.name}`, entity: "category", entityId: id, buildingId: null });
  }
  res.json({ category });
});

categoriesRouter.delete("/:id", requireRole("MANAGER"), async (req, res) => {
  const category = await prisma.category.delete({ where: { id: param(req, "id") } });
  await audit(req, { action: "category.delete", summary: `Deleted category ${category.name}`, entity: "category", entityId: category.id, buildingId: null });
  res.json({ ok: true });
});

export const suppliersRouter = Router();

suppliersRouter.get("/", async (_req, res) => {
  const suppliers = await prisma.supplier.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { items: true, stockEntries: true } } },
  });
  res.json({ suppliers });
});

const opt = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  contactName: opt,
  email: opt,
  phone: opt,
  notes: opt,
});

suppliersRouter.post("/", requireRole("MANAGER"), async (req, res) => {
  const supplier = await prisma.supplier.create({ data: supplierSchema.parse(req.body) });
  await audit(req, { action: "supplier.create", summary: `Added supplier ${supplier.name}`, entity: "supplier", entityId: supplier.id, buildingId: null });
  res.status(201).json({ supplier });
});

suppliersRouter.patch("/:id", requireRole("MANAGER"), async (req, res) => {
  const id = param(req, "id");
  const before = await prisma.supplier.findUnique({ where: { id } });
  const supplier = await prisma.supplier.update({ where: { id }, data: onlySent(supplierSchema.partial().parse(req.body), req.body) });
  const diff = before ? changes(before, supplier, ["name", "contactName", "email", "phone", "notes"]) : {};
  if (Object.keys(diff).length) {
    await audit(req, { action: "supplier.update", summary: `Updated supplier ${supplier.name}: ${fieldList(Object.keys(diff))}`, entity: "supplier", entityId: id, details: { changes: diff }, buildingId: null });
  }
  res.json({ supplier });
});

suppliersRouter.delete("/:id", requireRole("MANAGER"), async (req, res) => {
  const supplier = await prisma.supplier.delete({ where: { id: param(req, "id") } });
  await audit(req, { action: "supplier.delete", summary: `Deleted supplier ${supplier.name}`, entity: "supplier", entityId: supplier.id, buildingId: null });
  res.json({ ok: true });
});
