import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { badRequest, param } from "../lib/http.js";
import { requireRole } from "../middleware/auth.js";

export const usersRouter = Router();
usersRouter.use(requireRole("ADMIN"));

const select = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
  buildingId: true,
  building: { select: { id: true, name: true } },
  lastLoginAt: true,
  createdAt: true,
} as const;

const roleEnum = z.enum(["ADMIN", "MANAGER", "STAFF"]);

usersRouter.get("/", async (_req, res) => {
  const users = await prisma.user.findMany({ select, orderBy: [{ active: "desc" }, { name: "asc" }] });
  res.json({ users });
});

const createSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().toLowerCase().email(),
  role: roleEnum,
  // Empty = can switch between all buildings.
  buildingId: z.string().trim().nullish().transform((v) => v || null),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

usersRouter.post("/", async (req, res) => {
  const data = createSchema.parse(req.body);
  const user = await prisma.user.create({
    data: {
      name: data.name,
      email: data.email,
      role: data.role,
      buildingId: data.buildingId,
      passwordHash: await bcrypt.hash(data.password, 12),
    },
    select,
  });
  res.status(201).json({ user });
});

const updateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  role: roleEnum.optional(),
  active: z.boolean().optional(),
  buildingId: z.string().trim().nullish().transform((v) => (v === undefined ? undefined : v || null)),
  password: z.string().min(8, "Password must be at least 8 characters").optional(),
});

usersRouter.patch("/:id", async (req, res) => {
  const id = param(req, "id");
  const data = updateSchema.parse(req.body);
  if (id === req.user!.id && (data.role && data.role !== "ADMIN")) {
    throw badRequest("You cannot remove your own admin role");
  }
  if (id === req.user!.id && data.active === false) {
    throw badRequest("You cannot deactivate your own account");
  }
  const { password, ...rest } = data;
  const user = await prisma.user.update({
    where: { id },
    data: { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 12) } : {}) },
    select,
  });
  res.json({ user });
});
