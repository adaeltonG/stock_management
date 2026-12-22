export const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export const qty = (v: unknown) => num(v).toLocaleString(undefined, { maximumFractionDigits: 3 });

/** Pounds, to the penny: "£1,234.50", "-£3.20". */
export const money = (v: unknown) => {
  const n = num(v);
  return `${n < 0 ? "-" : ""}£${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** A price for an input box: "17.80" rather than "17.8"; prices with more decimals (0.925) keep them. */
export const priceText = (v: unknown) => {
  const n = num(v);
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6 ? n.toFixed(2) : String(n);
};

const pad = (n: number) => String(n).padStart(2, "0");

/** "22/12/2026", whatever language the browser is set to. */
export const date = (v: string | Date | null | undefined) => {
  if (!v) return "";
  const d = new Date(v);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/** "22/12/2026 13:48", 24-hour clock. */
export const dateTime = (v: string | Date | null | undefined) => {
  if (!v) return "";
  const d = new Date(v);
  return `${date(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const isoDate = (d: Date) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};

export const movementLabel: Record<string, string> = {
  IN: "Received",
  OUT: "Taken out",
  ADJUSTMENT: "Adjustment",
  STOCKTAKE: "Stock take",
};

/** "1 can", "3 cans", "2 boxes", "5 kg": an amount with its unit, for staff-facing text. */
export function units(n: unknown, unit: string) {
  const v = num(n);
  const u = unit.trim();
  const same = /^(each|kg|g|mg|l|ml|cl|lb|oz|m|cm|mm)$/i.test(u) || /[^s]s$/i.test(u);
  const word = v === 1 || same ? u : /(ss|x|ch|sh)$/i.test(u) ? `${u}es` : `${u}s`;
  return `${qty(v)} ${word}`;
}

/** The name of a pack of `size` units: the item's own pack name when it has one ("Case 24"), else "pack of 12". */
export function packName(size: unknown, packs?: { name: string; size: string }[] | null) {
  const n = num(size);
  return packs?.find((p) => num(p.size) === n)?.name ?? `pack of ${qty(n)}`;
}

/**
 * A delivery line's amount: "720 bottles", or "60 × Case 12 (720 bottles)" when it came in packs.
 * `unit` falls back to "unit" for lines not yet matched to an item.
 */
export function lineAmount(l: { quantity: unknown; packSize?: unknown; item?: { unit: string; packs?: { name: string; size: string }[] } | null }) {
  const size = num(l.packSize) || 1;
  const unit = l.item?.unit ?? "unit";
  if (size === 1) return units(l.quantity, unit);
  return `${qty(l.quantity)} × ${packName(size, l.item?.packs)} (${units(num(l.quantity) * size, unit)})`;
}
