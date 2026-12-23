import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { param } from "../lib/http.js";
import { ensureStocks } from "../lib/stock.js";
import { requireRole } from "../middleware/auth.js";
import { audit, changes, fieldList } from "../lib/audit.js";

export const buildingsRouter = Router();

/** Buildings this user can switch between (just their own if they are tied to one). */
buildingsRouter.get("/", async (req, res) => {
  const all = req.query.all === "true" && req.user!.role === "ADMIN";
  const buildings = await prisma.building.findMany({
    where: {
      ...(all ? {} : { active: true }),
      ...(req.user!.buildingId ? { id: req.user!.buildingId } : {}),
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  res.json({ buildings });
});

const schema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  active: z.boolean().optional(),
  sortOrder: z.coerce.number().int().optional(),
});

buildingsRouter.post("/", requireRole("ADMIN"), async (req, res) => {
  const data = schema.parse(req.body);
  const building = await prisma.$transaction(async (tx) => {
    const created = await tx.building.create({ data });
    await ensureStocks(tx); // every item gets a (zero) stock row in the new building
    return created;
  });
  await audit(req, { action: "building.create", summary: `Added building ${building.name}`, entity: "building", entityId: building.id, buildingId: building.id });
  res.status(201).json({ building });
});

buildingsRouter.patch("/:id", requireRole("ADMIN"), async (req, res) => {
  const data = schema.partial().parse(req.body);
  const id = param(req, "id");
  const before = await prisma.building.findUnique({ where: { id } });
  const building = await prisma.building.update({ where: { id }, data });
  const diff = before ? changes(before, building, ["name", "active", "sortOrder"]) : {};
  if (Object.keys(diff).length) {
    await audit(req, { action: "building.update", summary: `Updated building ${building.name}: ${fieldList(Object.keys(diff))}`, entity: "building", entityId: id, details: { changes: diff }, buildingId: id });
  }
  res.json({ building });
});
