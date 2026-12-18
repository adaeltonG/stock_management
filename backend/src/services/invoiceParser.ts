/**
 * Turns raw OCR text from an invoice photo into structured data.
 * This is heuristic: results are always shown to a person for review before stock is updated.
 */

export interface ParsedLine {
  description: string;
  quantity: number;
  unitCost: number;
  raw: string;
}

export interface ParsedInvoice {
  invoiceNumber: string | null;
  invoiceDate: Date | null;
  supplierGuess: string | null;
  total: number | null;
  lines: ParsedLine[];
}

const SKIP_LINE =
  /\b(sub\s*-?total|total|vat|tax|gst|balance|amount\s+due|due|discount|delivery|shipping|freight|change|cash|card|paid|payment|invoice|tel|phone|fax|email|www|account|acc|bank|iban|swift|page|reg|vat\s*no)\b/i;

const NUM_TOKEN = /^[(-]?[£$€R]?\s?\d[\d,.]*\)?[%]?$/;

/** Parse numbers like 1,234.56 / 1.234,56 / 12,50 / R12.00 */
export function parseNumber(token: string): number | null {
  let t = token.replace(/[£$€R()\s]/g, "");
  if (t.endsWith("%")) return null;
  if (!/\d/.test(t)) return null;
  const lastComma = t.lastIndexOf(",");
  const lastDot = t.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // whichever separator comes last is the decimal separator
    t = lastComma > lastDot ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (lastComma > -1) {
    const decimals = t.length - lastComma - 1;
    t = decimals === 3 && t.indexOf(",") === lastComma ? t.replace(",", "") : t.replace(/,/g, ".");
    // multiple commas e.g. 1,234,567 -> thousands
    if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, "");
  } else if ((t.match(/\./g) ?? []).length > 1) {
    t = t.replace(/\./g, "");
  }
  const n = Number.parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.02);
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const isWholeish = (n: number) => Math.abs(n - Math.round(n)) < 0.001;

const DATE_RX = [
  /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/, // 2026-03-12
  /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/, // 12/03/2026
];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const TEXT_DATE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b|\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/;

function validDate(y: number, m: number, d: number): Date | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return date.getUTCMonth() === m - 1 ? date : null;
}

export function findDate(text: string): Date | null {
  const labelled = text.match(/(?:invoice\s*date|date|dated)\s*[:.]?\s*([^\n]{6,30})/i);
  const candidates = labelled ? [labelled[1], text] : [text];
  for (const src of candidates) {
    const iso = src.match(DATE_RX[0]);
    if (iso) {
      const d = validDate(+iso[1], +iso[2], +iso[3]);
      if (d) return d;
    }
    const dmy = src.match(DATE_RX[1]);
    if (dmy) {
      let [a, b] = [+dmy[1], +dmy[2]];
      // Default to day/month; swap if that is impossible.
      if (b > 12 && a <= 12) [a, b] = [b, a];
      const d = validDate(+dmy[3], b, a);
      if (d) return d;
    }
    const t = src.match(TEXT_DATE);
    if (t) {
      const [day, mon, year] = t[1] ? [+t[1], t[2], +t[3]] : [+t[5], t[4], +t[6]];
      const m = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
      if (m >= 0) {
        const d = validDate(year, m + 1, day);
        if (d) return d;
      }
    }
  }
  return null;
}

export function findInvoiceNumber(text: string): string | null {
  const rx =
    // [ \t] rather than \s so a match never runs onto the next line
    /\b(?:invoice|inv|bill|document|doc)\b\.?[ \t]*(?:no\.?|number|num|nr\.?|#)?[ \t]*[:#.]?[ \t]*([A-Z0-9][A-Z0-9\-/]{2,24})/gi;
  for (const m of text.matchAll(rx)) {
    if (/\d/.test(m[1])) return m[1].replace(/[.\-/]+$/, "");
  }
  return null;
}

function findTotal(lines: string[]): number | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (/\btotal\b/i.test(l) && !/sub\s*-?total/i.test(l)) {
      const nums = l.split(/\s+/).map(parseNumber).filter((n): n is number => n !== null);
      if (nums.length) return nums[nums.length - 1];
    }
  }
  return null;
}

function parseItemLine(raw: string): ParsedLine | null {
  const line = raw
    .replace(DATE_RX[0], " ")
    .replace(DATE_RX[1], " ")
    .replace(/[|_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length < 4 || SKIP_LINE.test(line)) return null;

  const tokens = line.split(" ");
  const nums: number[] = [];
  let end = tokens.length;
  // Collect the trailing run of numbers (ignoring unit words like "ea" between them).
  while (end > 0 && nums.length < 4) {
    const tok = tokens[end - 1];
    if (NUM_TOKEN.test(tok)) {
      const n = parseNumber(tok);
      if (n === null) break;
      nums.unshift(n);
      end--;
    } else if (/^(ea|each|x|@|kg|g|l|ml|pcs?|units?|cs|case|box|pk)$/i.test(tok) && nums.length > 0) {
      end--;
    } else break;
  }
  if (nums.length === 0) return null;

  let descTokens = tokens.slice(0, end);
  // Leading quantity, e.g. "2 x Coke 330ml 24.00" or "2 Coke ..."
  let leadingQty: number | null = null;
  if (descTokens.length > 1 && /^\d+([.,]\d+)?$/.test(descTokens[0])) {
    const n = parseNumber(descTokens[0]);
    if (n !== null && n > 0 && n < 10000) {
      leadingQty = n;
      descTokens = descTokens.slice(descTokens[1]?.toLowerCase() === "x" ? 2 : 1);
    }
  }
  const description = descTokens.join(" ").replace(/^[-*.#:\s]+|[-*.:\s]+$/g, "");
  if ((description.match(/[A-Za-z]/g) ?? []).length < 2) return null;

  let quantity = 1;
  let unitCost = 0;
  if (nums.length >= 3) {
    const [a, b, c] = nums.slice(-3);
    if (close(a * b, c)) [quantity, unitCost] = isWholeish(a) || !isWholeish(b) ? [a, b] : [b, a];
    else if (leadingQty !== null && close(leadingQty * b, c)) [quantity, unitCost] = [leadingQty, b];
    else if (leadingQty !== null) [quantity, unitCost] = [leadingQty, c / leadingQty]; // last number is the line total
    else [quantity, unitCost] = [a, b];
  } else if (nums.length === 2) {
    const [a, b] = nums;
    if (leadingQty !== null && close(leadingQty * a, b)) [quantity, unitCost] = [leadingQty, a];
    else if (close(a, b)) [quantity, unitCost] = [leadingQty ?? 1, a];
    else if (isWholeish(a) && a > 0 && a < 10000 && b > a) [quantity, unitCost] = [a, b / a];
    else [quantity, unitCost] = [leadingQty ?? 1, a];
  } else {
    if (leadingQty === null) return null; // a single number without a quantity is rarely an item line
    [quantity, unitCost] = [leadingQty, nums[0] / leadingQty];
  }
  if (!(quantity > 0) || quantity > 100000) return null;
  return { description, quantity: r3(quantity), unitCost: r2(Math.max(0, unitCost)), raw };
}

export function parseInvoiceText(text: string, knownSuppliers: { id: string; name: string }[] = []): ParsedInvoice & {
  supplierId: string | null;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const lower = text.toLowerCase();
  const supplier = knownSuppliers
    .filter((s) => s.name.length >= 3 && lower.includes(s.name.toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0];
  const supplierGuess =
    supplier?.name ??
    lines.slice(0, 6).find((l) => (l.match(/[A-Za-z]/g) ?? []).length >= 3 && !/invoice|date|tel|page/i.test(l)) ??
    null;

  return {
    invoiceNumber: findInvoiceNumber(text),
    invoiceDate: findDate(text),
    supplierGuess,
    supplierId: supplier?.id ?? null,
    total: findTotal(lines),
    lines: lines.map(parseItemLine).filter((l): l is ParsedLine => l !== null),
  };
}

// ---------- matching invoice descriptions to stock items ----------

export interface MatchableItem {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const tokensOf = (s: string) => norm(s).split(" ").filter((t) => t.length > 1);

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = norm(s).replace(/ /g, "");
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function dice(a: string, b: string): number {
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  let total = 0;
  for (const [g, n] of A) {
    inter += Math.min(n, B.get(g) ?? 0);
    total += n;
  }
  for (const n of B.values()) total += n;
  return total ? (2 * inter) / total : 0;
}

export function scoreMatch(description: string, item: MatchableItem): number {
  const descTokens = new Set(tokensOf(description));
  if (item.barcode && descTokens.has(item.barcode.toLowerCase())) return 1;
  if (descTokens.has(item.sku.toLowerCase())) return 1;
  const nameTokens = tokensOf(item.name);
  if (nameTokens.length === 0) return 0;
  let hits = 0;
  for (const t of nameTokens) {
    if (descTokens.has(t)) hits += 1;
    else if (t.length >= 4 && [...descTokens].some((d) => d.length >= 4 && (d.startsWith(t.slice(0, 4)) || t.startsWith(d.slice(0, 4))))) hits += 0.6;
  }
  const tokenScore = hits / nameTokens.length;
  return Math.max(tokenScore * 0.95, dice(description, item.name));
}

export function rankMatches(description: string, items: MatchableItem[], limit = 3) {
  return items
    .map((item) => ({ item, score: Math.round(scoreMatch(description, item) * 100) / 100 }))
    .filter((m) => m.score >= 0.35)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export const AUTO_MATCH_THRESHOLD = 0.6;
