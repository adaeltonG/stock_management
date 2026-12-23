import { Router } from "express";
import bcrypt from "bcryptjs";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../db.js";
import { HttpError, badRequest, param } from "../lib/http.js";
import { loginName } from "../lib/loginName.js";
import { audit } from "../lib/audit.js";
import { clearAuthCookie, requireAuth, revokeSessions, sessionIdFrom, setAuthCookie, startSession } from "../middleware/auth.js";

export const authRouter = Router();

/** Failed sign-ins in a row before an account is locked, and for how long. */
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
const LOCKED_MESSAGE = `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes or ask an administrator.`;

/**
 * Compared against when the username doesn't exist, so a wrong username takes as long to answer
 * as a wrong password and the timing doesn't reveal which accounts exist.
 */
const DUMMY_HASH = bcrypt.hashSync("no-such-user-placeholder", 12);

/**
 * Failed attempts for usernames that don't exist, kept in memory (they have no database row).
 * Gives them the same lockout answer as real accounts. Bounded so it can't grow without limit.
 */
const unknownFails = new Map<string, { count: number; until: number }>();
const UNKNOWN_MAX = 5000;

function unknownLocked(name: string) {
  const e = unknownFails.get(name);
  return Boolean(e && e.count >= MAX_FAILS && e.until > Date.now());
}

function noteUnknownFail(name: string) {
  const now = Date.now();
  const e = unknownFails.get(name);
  const count = (e && e.until > now ? e.count : 0) + 1;
  unknownFails.delete(name);
  unknownFails.set(name, { count, until: now + LOCK_MINUTES * 60_000 });
  if (unknownFails.size > UNKNOWN_MAX) unknownFails.delete(unknownFails.keys().next().value!);
}

/**
 * Per network address: at most 20 failed sign-ins in 15 minutes. Successful ones don't count,
 * so a whole office behind one address can still sign in normally.
 */
const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many sign-in attempts from this network. Try again in 15 minutes." });
  },
});

const loginSchema = z.object({
  email: loginName,
  password: z.string().min(1).max(200),
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });

  // Locked: answer before checking the password, so guessing during a lock tells nothing.
  if (user?.lockedUntil && user.lockedUntil > new Date()) throw new HttpError(429, LOCKED_MESSAGE);
  if (!user && unknownLocked(email)) throw new HttpError(429, LOCKED_MESSAGE);

  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !passwordOk || !user.active) {
    if (!user) {
      noteUnknownFail(email);
      await audit(req, { action: "auth.login_failed", summary: `Failed sign-in for unknown user "${email}"`, userId: null, actorName: email, buildingId: null });
    } else {
      const fails = user.failedLogins + 1;
      const lock = fails >= MAX_FAILS;
      await prisma.user.update({
        where: { id: user.id },
        data: lock ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLogins: fails },
      });
      const why = !user.active ? "account disabled" : "wrong password";
      await audit(req, {
        action: lock ? "auth.locked" : "auth.login_failed",
        summary: lock ? `${user.name} locked for ${LOCK_MINUTES} minutes after ${MAX_FAILS} failed sign-ins` : `Failed sign-in for ${user.name} (${why})`,
        entity: "user",
        entityId: user.id,
        userId: user.id,
        actorName: user.name,
        buildingId: null,
      });
      if (lock) throw new HttpError(429, LOCKED_MESSAGE);
    }
    throw new HttpError(401, "Incorrect username or password");
  }

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null } });
  setAuthCookie(res, await startSession(req, user.id));
  await audit(req, { action: "auth.login", summary: `${user.name} signed in`, entity: "user", entityId: user.id, userId: user.id, actorName: user.name, buildingId: null });
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role, buildingId: user.buildingId } });
});

authRouter.post("/logout", async (req, res) => {
  const sid = sessionIdFrom(req);
  if (sid) {
    const session = await prisma.session.findUnique({ where: { id: sid }, select: { revokedAt: true, user: { select: { id: true, name: true } } } });
    if (session && !session.revokedAt) {
      await prisma.session.update({ where: { id: sid }, data: { revokedAt: new Date() } });
      await audit(req, { action: "auth.logout", summary: `${session.user.name} signed out`, entity: "user", entityId: session.user.id, userId: session.user.id, actorName: session.user.name, buildingId: null });
    }
  }
  clearAuthCookie(res);
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/** The devices this user is signed in on. */
authRouter.get("/sessions", requireAuth, async (req, res) => {
  const sessions = await prisma.session.findMany({
    where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, createdAt: true, lastSeenAt: true, ip: true, userAgent: true },
  });
  res.json({ sessions: sessions.map((s) => ({ ...s, current: s.id === req.sessionId })) });
});

/** Signs out one of this user's own devices. */
authRouter.delete("/sessions/:id", requireAuth, async (req, res) => {
  const id = param(req, "id");
  const { count } = await prisma.session.updateMany({ where: { id, userId: req.user!.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (count) await audit(req, { action: "auth.session_revoked", summary: `${req.user!.name} signed out a device`, entity: "user", entityId: req.user!.id, buildingId: null });
  res.json({ ok: true });
});

/** "Sign out everywhere else": ends every session except this one. */
authRouter.post("/logout-others", requireAuth, async (req, res) => {
  const count = await revokeSessions(req.user!.id, req.sessionId);
  await audit(req, { action: "auth.logout_others", summary: `${req.user!.name} signed out ${count} other device${count === 1 ? "" : "s"}`, entity: "user", entityId: req.user!.id, buildingId: null });
  res.json({ ok: true, count });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "New password must be at least 8 characters").max(200),
});

authRouter.post("/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw badRequest("Current password is incorrect");
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(newPassword, 12) },
  });
  // A new password signs out every other device, in case the old one was known to someone else.
  const count = await revokeSessions(user.id, req.sessionId);
  await audit(req, { action: "auth.password_changed", summary: `${user.name} changed their password${count ? ` (${count} other device${count === 1 ? "" : "s"} signed out)` : ""}`, entity: "user", entityId: user.id, buildingId: null });
  res.json({ ok: true });
});
