import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { badRequest, notFound, param } from "../lib/http.js";
import { loginName } from "../lib/loginName.js";
import { requireRole, revokeSessions } from "../middleware/auth.js";
import { audit, changes } from "../lib/audit.js";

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
  email: loginName,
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
  await audit(req, {
    action: "user.create",
    summary: `Created user ${user.name} (${user.email}) as ${user.role.toLowerCase()}`,
    entity: "user",
    entityId: user.id,
    details: { role: user.role, building: user.building?.name ?? "All buildings" },
    buildingId: null,
  });
  res.status(201).json({ user });
});

const updateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  email: loginName.optional(),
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
  const before = await prisma.user.findUnique({ where: { id }, select });
  if (!before) throw notFound("User");
  const user = await prisma.user.update({
    where: { id },
    // Unlocks the account too, so an admin can let a locked-out user straight back in.
    data: { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 12), failedLogins: 0, lockedUntil: null } : {}) },
    select,
  });

  const diff = changes(before, user, ["name", "email", "role", "active", "buildingId"]);
  // Access changed: end their sessions so the change applies everywhere straight away.
  const accessChanged = Boolean(password || diff.role || diff.active || diff.buildingId || diff.email);
  const signedOut = accessChanged && id !== req.user!.id ? await revokeSessions(id) : accessChanged ? await revokeSessions(id, req.sessionId) : 0;

  if (diff.buildingId) {
    const rows = await prisma.building.findMany({ select: { id: true, name: true } });
    const name = (v: unknown) => (v ? (rows.find((r) => r.id === v)?.name ?? String(v)) : "All buildings");
    diff.buildingId = { from: name(diff.buildingId.from), to: name(diff.buildingId.to) };
  }
  const what = [
    ...Object.keys(diff).map((f) => (f === "active" ? (user.active ? "reactivated" : "deactivated") : f === "buildingId" ? "building" : f)),
    ...(password ? ["password reset"] : []),
  ];
  if (what.length) {
    await audit(req, {
      action: diff.role ? "user.role" : password ? "user.password_reset" : diff.active ? (user.active ? "user.reactivate" : "user.deactivate") : "user.update",
      summary: `Updated user ${user.name}: ${what.join(", ")}`,
      entity: "user",
      entityId: user.id,
      details: { changes: diff, passwordReset: Boolean(password), devicesSignedOut: signedOut },
      buildingId: null,
    });
  }
  res.json({ user });
});

/** Signs a user out of every device, e.g. a lost phone or a shared password. */
usersRouter.post("/:id/sign-out", async (req, res) => {
  const id = param(req, "id");
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!user) throw notFound("User");
  const count = await revokeSessions(id, id === req.user!.id ? req.sessionId : undefined);
  await audit(req, { action: "user.sign_out", summary: `Signed ${user.name} out of ${count} device${count === 1 ? "" : "s"}`, entity: "user", entityId: id, buildingId: null });
  res.json({ ok: true, count });
});
