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

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

export function setAuthCookie(res: Response, token: string) {
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    maxAge: 1000 * 60 * 60 * 12,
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

/** Requires a valid session; loads the user fresh so role changes / deactivation apply immediately. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = readToken(req);
  if (!token) return next(new HttpError(401, "Not signed in"));
  let userId: string;
  try {
    const payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    userId = String(payload.sub);
  } catch {
    return next(new HttpError(401, "Session expired, please sign in again"));
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true, active: true, buildingId: true },
  });
  if (!user || !user.active) return next(new HttpError(401, "Account is disabled"));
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
