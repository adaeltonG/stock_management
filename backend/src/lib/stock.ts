import { prisma, Prisma, type MovementType } from "../db.js";
import { badRequest } from "./http.js";

type Tx = Prisma.TransactionClient;

export interface MovementInput {
  itemId: string;
  buildingId: string;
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

/** Atomically changes an item's quantity in one building and records the movement. Must run inside a transaction. */
export async function applyMovement(tx: Tx, m: MovementInput) {
  const stock = await tx.itemStock.upsert({
    where: { itemId_buildingId: { itemId: m.itemId, buildingId: m.buildingId } },
    create: { itemId: m.itemId, buildingId: m.buildingId, quantity: m.delta },
    update: { quantity: { increment: m.delta } },
    select: { quantity: true, item: { select: { name: true, unit: true } } },
  });
  const item = stock.item;
  const after = Number(stock.quantity);
  const before = round3(after - m.delta);
  if (m.preventNegative && after < 0) {
    throw badRequest(
      `Not enough "${item.name}" in stock: only ${fmtQty(before)} ${item.unit} available.`,
    );
  }
  return tx.stockMovement.create({
    data: {
      itemId: m.itemId,
      buildingId: m.buildingId,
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

/** Make sure every item has a stock row in every building (new items, new buildings, imports). */
export async function ensureStocks(tx: Tx | typeof prisma, itemIds?: string[], reorderLevel?: number) {
  const [buildings, items] = await Promise.all([
    tx.building.findMany({ select: { id: true } }),
    itemIds ? Promise.resolve(itemIds.map((id) => ({ id }))) : tx.item.findMany({ select: { id: true } }),
  ]);
  if (!buildings.length || !items.length) return;
  await tx.itemStock.createMany({
    data: items.flatMap((i) => buildings.map((b) => ({ itemId: i.id, buildingId: b.id, reorderLevel: reorderLevel ?? 0 }))),
    skipDuplicates: true,
  });
}

/** Current quantity and reorder level of an item in a building. */
export async function stockOf(tx: Tx | typeof prisma, itemId: string, buildingId: string) {
  const s = await tx.itemStock.findUnique({
    where: { itemId_buildingId: { itemId, buildingId } },
    select: { quantity: true, reorderLevel: true },
  });
  return { quantity: Number(s?.quantity ?? 0), reorderLevel: Number(s?.reorderLevel ?? 0) };
}

/** Items offered in a building: those for every building, plus those picked for this one. */
export const availableIn = (buildingId: string): Prisma.ItemWhereInput => ({
  OR: [{ allBuildings: true }, { buildings: { some: { id: buildingId } } }],
});

/**
 * Stock rows to list in a building: items offered there, plus any taken off it that still
 * have stock there, so nothing on the shelves ever drops out of sight.
 */
export const shownIn = (buildingId: string): Prisma.ItemStockWhereInput => ({
  buildingId,
  OR: [{ item: availableIn(buildingId) }, { quantity: { not: 0 } }],
});
