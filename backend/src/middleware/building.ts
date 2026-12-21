import type { NextFunction, Request, Response } from "express";
import { prisma } from "../db.js";
import { HttpError, forbidden } from "../lib/http.js";

export interface CurrentBuilding {
  id: string;
  name: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      building?: CurrentBuilding;
    }
  }
}

/** Header the frontend sends with the building selected in the switcher. */
export const BUILDING_HEADER = "x-building";

/** Can this user work with records of the given building? */
export function canAccessBuilding(req: Request, buildingId: string) {
  return !req.user?.buildingId || req.user.buildingId === buildingId;
}

/** Throws unless the user may work in the building a record belongs to. */
export function assertBuildingAccess(req: Request, buildingId: string) {
  if (!canAccessBuilding(req, buildingId)) throw forbidden("This belongs to a building you don't have access to");
}

/**
 * Resolves the building this request works on: the X-Building header (or ?building= for
 * download links), limited to the user's own building when they have one.
 * Falls back to the user's building, then the first active building.
 */
export async function requireBuilding(req: Request, _res: Response, next: NextFunction) {
  const user = req.user;
  if (!user) return next(new HttpError(401, "Not signed in"));
  const header = req.header(BUILDING_HEADER)?.trim();
  const query = typeof req.query.building === "string" ? req.query.building.trim() : "";
  const wanted = header || query;

  if (user.buildingId && wanted && wanted !== user.buildingId) {
    return next(forbidden("You only have access to your own building"));
  }
  const id = user.buildingId ?? wanted;
  const building = id
    ? await prisma.building.findFirst({ where: { id, active: true }, select: { id: true, name: true } })
    : await prisma.building.findFirst({
        where: { active: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true },
      });
  if (!building) return next(new HttpError(400, "Unknown building. Pick a building and try again."));
  req.building = building;
  next();
}

/** The building resolved by requireBuilding. */
export const bid = (req: Request) => req.building!.id;
