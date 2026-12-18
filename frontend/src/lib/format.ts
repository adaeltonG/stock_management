export const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export const qty = (v: unknown) => num(v).toLocaleString(undefined, { maximumFractionDigits: 3 });

export const money = (v: unknown) =>
  num(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const date = (v: string | Date | null | undefined) =>
  v ? new Date(v).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "";

export const dateTime = (v: string | Date | null | undefined) =>
  v
    ? new Date(v).toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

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
