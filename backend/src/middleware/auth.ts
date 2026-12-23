import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { prisma, type Role } from "../db.js";
import { HttpError, forbidden } from "../lib/http.js";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Building the user is limited to; null = all buildings. */
  buildingId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const AUTH_COOKIE = "stock_token";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** The signed-in device (Session row) behind this request. */
      sessionId?: string;
    }
  }
}

const HOUR = 60 * 60 * 1000;

/**
 * Starts a session for this device and returns the login token. The token only carries the
 * session id: signing out, a password change or an admin action revokes the row, and the token
 * stops working at once even though it hasn't expired.
 */
export async function startSession(req: Request, userId: string): Promise<string> {
  const session = await prisma.session.create({
    data: {
      userId,
      expiresAt: new Date(Date.now() + config.sessionHours * HOUR),
      ip: req.ip ?? null,
      userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
    },
  });
  // Tidy up: sessions that ended more than 30 days ago.
  const cutoff = new Date(Date.now() - 30 * 24 * HOUR);
  void prisma.session
    .deleteMany({ where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] } })
    .catch(() => {});
  return jwt.sign({ sub: userId, sid: session.id }, config.jwtSecret, { expiresIn: `${config.sessionHours}h` });
}

/** Signs out every device of a user, except `keep` (the current one) when given. */
export async function revokeSessions(userId: string, keep?: string): Promise<number> {
  const { count } = await prisma.session.updateMany({
    where: { userId, revokedAt: null, ...(keep ? { id: { not: keep } } : {}) },
    data: { revokedAt: new Date() },
  });
  return count;
}

export function setAuthCookie(res: Response, token: string) {
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    maxAge: config.sessionHours * HOUR,
    path: config.cookiePath,
  });
}

export function clearAuthCookie(res: Response) {
  res.clearCookie(AUTH_COOKIE, { path: config.cookiePath });
}

function readToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7);
  return req.cookies?.[AUTH_COOKIE];
}

/** Reads the session id out of a token, or undefined if the token is missing, forged or expired. */
export function sessionIdFrom(req: Request): string | undefined {
  const token = readToken(req);
  if (!token) return undefined;
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
    return typeof payload.sid === "string" ? payload.sid : undefined;
  } catch {
    return undefined;
  }
}

const SEEN_EVERY = 5 * 60 * 1000;

/**
 * Requires a live session: the token must be valid and its session not signed out or expired.
 * Loads the user fresh each time, so role changes and deactivation apply immediately.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!readToken(req)) return next(new HttpError(401, "Not signed in"));
  const sid = sessionIdFrom(req);
  if (!sid) return next(new HttpError(401, "Session expired, please sign in again"));
  const session = await prisma.session.findUnique({
    where: { id: sid },
    select: {
      id: true,
      revokedAt: true,
      expiresAt: true,
      lastSeenAt: true,
      user: { select: { id: true, name: true, email: true, role: true, active: true, buildingId: true } },
    },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    return next(new HttpError(401, "Session expired, please sign in again"));
  }
  const user = session.user;
  if (!user.active) return next(new HttpError(401, "Account is disabled"));
  if (Date.now() - session.lastSeenAt.getTime() > SEEN_EVERY) {
    void prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  req.sessionId = session.id;
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role, buildingId: user.buildingId };
  next();
}

const rank: Record<Role, number> = { STAFF: 1, MANAGER: 2, ADMIN: 3 };

/** Allows users with at least the given role. */
export function requireRole(min: Role) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, "Not signed in"));
    if (rank[req.user.role] < rank[min]) return next(forbidden());
    next();
  };
}
