import { Prisma, type MovementType } from "../db.js";
import { badRequest } from "./http.js";

type Tx = Prisma.TransactionClient;

export interface MovementInput {
  itemId: string;
  type: MovementType;
  /** Signed change in quantity. */
  delta: number;
  userId?: string | null;
  unitCost?: number | null;
  reason?: string | null;
  reference?: string | null;
  stockEntryId?: string | null;
  stockTakeId?: string | null;
  /** Reject the change if it would make stock negative. */
  preventNegative?: boolean;
}

/** Atomically changes an item's quantity and records the movement. Must run inside a transaction. */
export async function applyMovement(tx: Tx, m: MovementInput) {
  const item = await tx.item.update({
    where: { id: m.itemId },
    data: { quantity: { increment: m.delta } },
    select: { id: true, name: true, unit: true, quantity: true },
  });
  const after = Number(item.quantity);
  const before = round3(after - m.delta);
  if (m.preventNegative && after < 0) {
    throw badRequest(
      `Not enough "${item.name}" in stock: only ${fmtQty(before)} ${item.unit} available.`,
    );
  }
  return tx.stockMovement.create({
    data: {
      itemId: m.itemId,
      type: m.type,
      quantity: m.delta,
      quantityBefore: before,
      quantityAfter: after,
      unitCost: m.unitCost ?? undefined,
      reason: m.reason ?? undefined,
      reference: m.reference ?? undefined,
      userId: m.userId ?? undefined,
      stockEntryId: m.stockEntryId ?? undefined,
      stockTakeId: m.stockTakeId ?? undefined,
    },
  });
}

export const round3 = (n: number) => Math.round(n * 1000) / 1000;
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const fmtQty = (n: number) => String(round3(n));

/** Generate the next free SKU like ITM-00042. */
export async function nextSku(tx: Tx | { item: Tx["item"] }): Promise<string> {
  let n = (await tx.item.count()) + 1;
  for (;;) {
    const sku = `ITM-${String(n).padStart(5, "0")}`;
    const exists = await tx.item.findUnique({ where: { sku }, select: { id: true } });
    if (!exists) return sku;
    n++;
  }
}
