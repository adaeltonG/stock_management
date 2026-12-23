import type { Request } from "express";
import { prisma, Prisma } from "../db.js";

export interface AuditInput {
  /** What happened, e.g. "user.update", "item.price", "auth.login_failed". */
  action: string;
  /** One readable line for the audit log page. */
  summary: string;
  entity?: string;
  entityId?: string;
  details?: Record<string, unknown>;
  /** Defaults to the signed-in user; pass explicitly for sign-in events. */
  userId?: string | null;
  actorName?: string | null;
  buildingId?: string | null;
}

/**
 * Records who did what. Never throws: a logging problem must not undo or block the action itself,
 * so failures are written to the server log instead.
 */
export async function audit(req: Request, input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: input.userId !== undefined ? input.userId : (req.user?.id ?? null),
        actorName: input.actorName !== undefined ? input.actorName : (req.user?.name ?? null),
        action: input.action,
        entity: input.entity,
        entityId: input.entityId,
        summary: input.summary.slice(0, 500),
        details: input.details ? (toJson(input.details) as Prisma.InputJsonValue) : undefined,
        ip: req.ip ?? null,
        buildingId: input.buildingId !== undefined ? input.buildingId : (req.building?.id ?? null),
      },
    });
  } catch (err) {
    console.error("Could not write audit log entry", input.action, err);
  }
}

/** Plain JSON for the details column: Decimals and Dates become strings. */
function toJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Prisma.Decimal) return value.toString();
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  return value;
}

const plain = (v: unknown) => (v === undefined ? null : (toJson(v) as unknown));

/** The fields that changed between two versions of a record: { field: { from, to } }. */
export function changes(before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const f of fields) {
    const a = plain(before[f]);
    const b = plain(after[f]);
    if (JSON.stringify(a) !== JSON.stringify(b)) out[f] = { from: a, to: b };
  }
  return out;
}

const LABELS: Record<string, string> = {
  costPrice: "cost price",
  categoryId: "category",
  supplierId: "supplier",
  buildingId: "building",
  reorderLevel: "reorder level",
  allBuildings: "availability",
  availability: "availability",
  sortOrder: "order",
  contactName: "contact",
  sku: "SKU",
  active: "active",
};

/** "cost price, reorder level" from the changed field names, for summaries. */
export const fieldList = (fields: string[]) => [...new Set(fields.map((f) => LABELS[f] ?? f))].join(", ");
