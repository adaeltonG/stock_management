import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { onlySent, param } from "../lib/http.js";
import { requireRole } from "../middleware/auth.js";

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
  res.status(201).json({ category });
});

categoriesRouter.patch("/:id", requireRole("MANAGER"), async (req, res) => {
  const category = await prisma.category.update({
    where: { id: param(req, "id") },
    data: categorySchema.parse(req.body),
  });
  res.json({ category });
});

categoriesRouter.delete("/:id", requireRole("MANAGER"), async (req, res) => {
  await prisma.category.delete({ where: { id: param(req, "id") } });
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
  res.status(201).json({ supplier });
});

suppliersRouter.patch("/:id", requireRole("MANAGER"), async (req, res) => {
  const supplier = await prisma.supplier.update({
    where: { id: param(req, "id") },
    data: onlySent(supplierSchema.partial().parse(req.body), req.body),
  });
  res.json({ supplier });
});

suppliersRouter.delete("/:id", requireRole("MANAGER"), async (req, res) => {
  await prisma.supplier.delete({ where: { id: param(req, "id") } });
  res.json({ ok: true });
});
