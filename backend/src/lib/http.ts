import type { Request } from "express";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, details);
export const notFound = (what = "Resource") => new HttpError(404, `${what} not found`);
export const forbidden = (msg = "You do not have permission to do this") => new HttpError(403, msg);
export const conflict = (msg: string) => new HttpError(409, msg);

/** Read a string query parameter (first value if repeated). */
export function q(req: Request, key: string): string | undefined {
  const v = req.query[key];
  if (Array.isArray(v)) return typeof v[0] === "string" ? v[0] : undefined;
  return typeof v === "string" && v !== "" ? v : undefined;
}

export function qInt(req: Request, key: string, fallback: number, max?: number): number {
  const n = Number.parseInt(q(req, key) ?? "", 10);
  const value = Number.isFinite(n) && n > 0 ? n : fallback;
  return max ? Math.min(value, max) : value;
}

/** Parse YYYY-MM-DD (or any Date-parsable string). `endOfDay` makes the range inclusive. */
export function qDate(req: Request, key: string, endOfDay = false): Date | undefined {
  const s = q(req, key);
  if (!s) return undefined;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T00:00:00` : s);
  if (Number.isNaN(d.getTime())) throw badRequest(`Invalid date for ${key}`);
  if (endOfDay) d.setHours(23, 59, 59, 999);
  return d;
}

/**
 * Zod 4 fills in defaults even for fields a .partial() schema leaves out, so an update that sends
 * one field would reset the others. Keep only the fields the request actually sent.
 */
export function onlySent<T extends object>(parsed: T, body: unknown): Partial<T> {
  const sent = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => k in sent)) as Partial<T>;
}

export function param(req: Request, key: string): string {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : String(v);
}
