/**
 * Turns raw OCR text from an invoice photo into structured data.
 * This is heuristic: results are always shown to a person for review before stock is updated.
 */

export interface ParsedLine {
  description: string;
  /** Supplier's stock code, when the invoice has one (e.g. "DJ9601"). */
  code: string | null;
  /** As on the invoice: number of packs (or units, for loose items). */
  quantity: number;
  /** As on the invoice: price of one pack. */
  unitCost: number;
  /** Units in one pack when the description says so ("12x330ml", "x24"), else null. */
  packSize: number | null;
  /** True when quantity x price matched a total printed on the same line. */
  checked: boolean;
  raw: string;
}

export interface ParsedInvoice {
  invoiceNumber: string | null;
  invoiceDate: Date | null;
  supplierGuess: string | null;
  /** Invoice total including VAT, when printed. */
  total: number | null;
  /** Total before VAT, when printed. */
  netTotal: number | null;
  vatTotal: number | null;
  lines: ParsedLine[];
}

/** Lines that are never items: totals, contact details, payment details, page furniture. */
const SKIP_LINE =
  /\b(sub\s*-?total|total\w*|vat|tax|gst|balance|amount\s+due|due|discount|delivery|deliver|shipping|freight|change|cash|card|paid|payment|invoice|tel|phone|fax|email|e-mail|www|account|acc|bank|iban|swift|sort\s*code|page|reg|vat\s*no|qty|quantity|description|price|goods\s*value|carried|brought\s*forward)\b/i;

const PRICE_TOKEN = /^[(-]?[£$€]?\d[\d,.]*\)?$/;
const PERCENT_TOKEN = /^[(-]?\d+(?:[.,]\d+)?\s*%\)?$|^%$/;
const UNIT_WORD = /^(ea|each|x|@|kg|g|l|ml|pcs?|units?|cs|case|cases|box|pk|pack|ctn|tray|bag)$/i;
/** A supplier stock code: letters and digits mixed, e.g. DJ9601, SC0621, CB894 (OCR may add a stray symbol). */
const CODE_TOKEN = /^(?=[A-Z0-9%]*\d)(?=[A-Z0-9%]*[A-Z])[A-Z0-9%]{3,12}$/i;

/** Parse numbers like 1,234.56 / 1.234,56 / 12,50 / £12.00 */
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

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.005);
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
  // [ \t] rather than \s so a match never runs onto the next line.
  // First "Invoice No. 48810240"; then a bare "Invoice SIN1047329" with several digits, so a postcode
  // next to the word ("INVOICE RG6 1PT") is not taken.
  const labelled = /\b(?:invoice|inv|bill|document|doc)\b\.?[ \t]*(?:no[.,]?|number|num|nr\.?|#)[ \t]*[:#.]?[ \t]*([A-Z0-9][A-Z0-9\-/]{2,24})/gi;
  const bare = /\b(?:invoice|inv|bill|document|doc)\b\.?[ \t]*[:#.]?[ \t]*([A-Z0-9][A-Z0-9\-/]{2,24})/gi;
  for (const m of text.matchAll(labelled)) if (/\d/.test(m[1])) return m[1].replace(/[.\-/]+$/, "");
  for (const m of text.matchAll(bare)) if ((m[1].match(/\d/g) ?? []).length >= 4) return m[1].replace(/[.\-/]+$/, "");
  return null;
}

/** The last money amount on a line (amounts written with pence, e.g. 6,286.34). */
function lastAmount(line: string): number | null {
  const amounts = line
    .split(/\s+/)
    .filter((t) => /\d[.,]\d{2}\)?$/.test(t) && !t.endsWith("%"))
    .map(parseNumber)
    .filter((n): n is number => n !== null);
  return amounts.length ? amounts[amounts.length - 1] : null;
}

function findTotals(lines: string[]) {
  const find = (rx: RegExp, not?: RegExp) => {
    for (let i = lines.length - 1; i >= 0; i--) {
      if (rx.test(lines[i]) && !(not && not.test(lines[i]))) {
        const n = lastAmount(lines[i]);
        if (n !== null) return n;
      }
    }
    return null;
  };
  const total =
    find(/\b(invoice|grand)\s*total|total\s*(due|payable|to\s*pay|amount)|amount\s*(due|payable)|balance\s*due/i) ??
    find(/\btotal\b/i, /\b(sub\s*-?total|net|vat|tax|items?|qty|quantity|units?|cases?)\b/i);
  const netTotal = find(/total\s*net|net\s*total|sub\s*-?total|total\s*(excl?|before)|goods\s*value/i);
  // "Total VAT 551.13", or a bare "VAT 768.58" at the end of a line (not "VAT %", "VAT No", the analysis table).
  const vatTotal =
    find(/total\s*vat|vat\s*total|total\s*tax/i, /analysis|rate/i) ??
    find(/\bvat\s*[:£]?\s*\d[\d,]*[.,]\d{2}\s*$/i, /analysis|rate|reg|no\b|number|%/i);
  return { total, netTotal, vatTotal };
}

/** Drop totals that can't be right for the lines read (e.g. "5,735.21" read as "35.21"). */
function saneTotals(t: { total: number | null; netTotal: number | null; vatTotal: number | null }, items: ParsedLine[]) {
  const sum = items.reduce((s, l) => s + l.quantity * l.unitCost, 0);
  const ok = (n: number | null) => (n !== null && (sum === 0 || n >= sum * 0.5) ? n : null);
  return withVat({ total: ok(t.total), netTotal: ok(t.netTotal), vatTotal: t.vatTotal });
}

/** VAT is the difference when the totals before and after VAT were read but the VAT line wasn't. */
function withVat<T extends { total: number | null; netTotal: number | null; vatTotal: number | null }>(t: T): T {
  if (t.vatTotal === null && t.total !== null && t.netTotal !== null && t.total > t.netTotal) return { ...t, vatTotal: r2(t.total - t.netTotal) };
  return t;
}

/** "12x330ml" -> 12, "24 x 40g" -> 24, "330ML CAN X24" -> 24, "case of 6" -> 6, "1x3kg" -> null. */
export function packSizeOf(text: string): number | null {
  // Wholesaler format "outer-inner": "6-2ltr" = 6 bottles, "3-96ea" = 3 boxes of 96, "6-4x125g" = 6 x 4 pots.
  // OCR often reads "l" as "1" and "g" as "9" here ("6-21tr", "12-1109").
  const dash = text.match(/\b(\d{1,3})-(?:(\d{1,3})\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(ea|ltr|1tr|lt|l|ml|m1|cl|c1|g|9|kg|gr)\b/i);
  if (dash) {
    const outer = Number(dash[1]);
    const inner = dash[2] ? Number(dash[2]) : dash[4].toLowerCase() === "ea" ? Number(dash[3]) : 1;
    const n = outer * inner;
    return n > 1 && n <= 1000 ? n : null;
  }
  const m =
    text.match(/\b(\d{1,3})\s*[x×]\s*\d+(?:[.,]\d+)?\s*[a-z]{0,3}\b/i) ??
    text.match(/\b[x×]\s?(\d{1,3})\b/i) ??
    text.match(/\b(?:case|pack|box|tray)\s+of\s+(\d{1,3})\b/i) ??
    text.match(/\b(\d{1,3})\s?(?:pk|pack)\b/i);
  const n = m ? Number(m[1]) : NaN;
  return n > 1 && n <= 500 ? n : null;
}

/** A wholesaler pack-size token: "24-330ml", "1-100pk", "1-1.357kg", "36-459" (45g misread). */
const DASH_PACK = /^\d{1,3}-(?:\d{1,3}[x×])?\d+(?:[.,]\d+)?[a-z]{0,3}$/i;

type Price = { value: number; text: string };

/** Values a quantity token may really be: OCR often reads a hand-drawn tick in front of it as 7, 1 or 4. */
function qtyCandidates(tok: string): number[] {
  const digits = tok.replace(/[^\d.,]/g, "");
  const n = parseNumber(digits);
  if (n === null || !(n > 0)) return [];
  const out = [n];
  if (/^\d{2,}$/.test(digits)) for (let i = 1; i < digits.length; i++) out.push(Number(digits.slice(i)));
  return out.filter((v) => v > 0 && v < 100000);
}

/** A price may have lost its decimal point ("£1213" for £12.13). */
const priceReadings = (p: Price) => (/[.,]/.test(p.text) ? [p.value] : [p.value, p.value / 100]);

function parseItemLine(raw: string): ParsedLine | null {
  const line = raw
    .replace(DATE_RX[0], " ")
    .replace(DATE_RX[1], " ")
    .replace(/[|_[\]{}]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (line.length < 6 || SKIP_LINE.test(line)) return null;

  // Table rules OCR stuck to numbers: "338.72," "209.60)" -> "338.72" "209.60".
  let tokens = line.split(" ").map((t) => (/^\d[\d,.]*\d[,.)]+$/.test(t) && !/^\(/.test(t) ? t.replace(/[,.)]+$/, "") : t));
  // Drop leading marks (ticks, bullets) that OCR turned into symbols.
  while (tokens.length && !/[A-Za-z0-9]/.test(tokens[0])) tokens.shift();
  if (tokens.length) tokens[0] = tokens[0].replace(/^[^A-Za-z0-9]+/, "");
  // ...or a tick read as a single letter right before the quantity ("Z 5 SC2006 ...").
  if (tokens.length > 2 && /^([A-Za-z]|[a-z]{2})$/.test(tokens[0]) && /^\d+$/.test(tokens[1])) tokens.shift();

  // Trailing run of prices, skipping percentages ("0%" promo, VAT rate) and unit words.
  const prices: Price[] = [];
  let end = tokens.length;
  while (end > 0 && prices.length < 6) {
    const tok = tokens[end - 1];
    if (PERCENT_TOKEN.test(tok)) end--;
    else if (PRICE_TOKEN.test(tok)) {
      const value = parseNumber(tok);
      if (value === null) break;
      prices.unshift({ value, text: tok });
      end--;
    } else if (UNIT_WORD.test(tok) && prices.length > 0) end--;
    else break;
  }
  if (prices.length === 0) return null;

  // Leading quantity (up to two number tokens: a tick read as "7" can come first), then an optional stock code.
  let start = 0;
  const leading: string[] = [];
  while (start < end && leading.length < 2 && /^\d+(?:[.,]\d+)?[-.:,]?$/.test(tokens[start])) leading.push(tokens[start++].replace(/[-.:,]$/, ""));
  // A tick or smudge read as a short mixed-case word before an ALL-CAPS name ("60 Ny DASH PINK", "Pry VITA COCO").
  if (start < end - 2 && /^([A-Z]?[a-z]{1,3}|[a-z]{1,2})$/.test(tokens[start]) && /^[A-Z][A-Z0-9]{2,}$/.test(tokens[start + 1]) && /^[A-Z0-9][A-Z0-9-]*$/.test(tokens[start + 2])) start++;
  if (start < end && tokens[start]?.toLowerCase() === "x" && leading.length) start++;
  let code: string | null = null;
  const codeTok = tokens[start]?.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9%]+$/g, "") ?? "";
  const codeWasUpper = codeTok === codeTok.toUpperCase();
  if (start < end - 1 && CODE_TOKEN.test(codeTok) && !/^\d+[x×]\d/i.test(codeTok)) {
    code = codeTok.replace(/%/g, "").toUpperCase();
    start++;
  }

  // Trailing columns between the description and the prices: line number, product code, "CL C"...
  let descTokens = tokens.slice(start, end);
  // Wholesaler layout "DESCRIPTION 24-330ml 6 06739 CL G": everything after the pack size is columns.
  const packAt = descTokens.findLastIndex((t) => DASH_PACK.test(t.replace(/[^A-Za-z0-9.]+$/, "")));
  if (packAt >= 1 && packAt < descTokens.length - 1 && descTokens.length - packAt <= 6 && descTokens.slice(packAt + 1).some((t) => /\d/.test(t))) {
    const cols = descTokens.slice(packAt + 1);
    descTokens = descTokens.slice(0, packAt + 1);
    descTokens[packAt] = descTokens[packAt].replace(/[^A-Za-z0-9.]+$/, "");
    const colCode = cols.map((t) => t.replace(/^[^A-Za-z0-9]+/, "")).find((t) => /^\d{4,8}$/.test(t));
    if (colCode) {
      // A leading "code" here was really the start of the name ("7UP ZERO 330ML CAN").
      if (code && codeWasUpper) descTokens.unshift(code);
      code = colCode;
    }
  }
  while (descTokens.length > 1 && /^(\d{1,8}|[A-Za-z]{1,2}|[A-Za-z]{1,2}\d{3,7}|[^A-Za-z0-9&].*)$/.test(descTokens[descTokens.length - 1])) {
    const t = descTokens.pop()!;
    if (!code && /^\d{4,8}$/.test(t)) code = t;
  }
  while (descTokens.length > 1 && !/[A-Za-z0-9]/.test(descTokens[0])) descTokens.shift();
  const description = descTokens.join(" ").replace(/^[-*.#:;,\s]+|[-*.:;,\s]+$/g, "");
  if (!/[A-Za-z]{3,}/.test(description) || (description.match(/[A-Za-z]/g) ?? []).length < 4) return null;
  // Mostly real words, not OCR noise ("CoE EE URS BEES = amSamom ...").
  const wordy = wordShare(description);

  const leadQtys = leading.flatMap(qtyCandidates);
  // Whole numbers among the prices can be the quantity too ("Coke 330ml 2 12.00 24.00").
  const priceQtys = prices.map((p, i) => ({ q: p.value, i })).filter(({ q, i }) => isWholeish(q) && q > 0 && q < 10000 && !/[.,]\d{2}/.test(prices[i].text));

  type Fit = { quantity: number; unitCost: number; score: number };
  let best: Fit | null = null;
  const consider = (f: Fit) => {
    if (!best || f.score > best.score) best = f;
  };
  // quantity x price = a later amount on the line (the net or line total).
  for (let ui = 0; ui < prices.length; ui++) {
    for (const u of priceReadings(prices[ui])) {
      if (!(u > 0)) continue;
      for (let ti = ui + 1; ti < prices.length; ti++) {
        const t = prices[ti].value;
        leadQtys.forEach((q, k) => {
          // Prefer the quantity as read (k small) and the first amount after the price (the net).
          if (close(q * u, t)) consider({ quantity: q, unitCost: u, score: 100 - k * 5 - (ti - ui - 1) - (u === prices[ui].value ? 0 : 3) });
        });
        for (const { q, i } of priceQtys) if (i < ui && close(q * u, t)) consider({ quantity: q, unitCost: u, score: 80 - (ti - ui - 1) });
      }
    }
  }
  // The quantity column is unreadable (a tick over it): amount / price gives it when that is a whole number.
  for (let ui = 0; ui + 1 < prices.length; ui++) {
    const [u, t] = [prices[ui], prices[ui + 1]];
    if (!/[.,]\d{2}$/.test(u.text) || !/[.,]\d{2}$/.test(t.text) || !(u.value > 0)) continue;
    const q = Math.round(t.value / u.value);
    if (q >= 1 && q <= 999 && Math.abs(q * u.value - t.value) <= 0.011) consider({ quantity: q, unitCost: u.value, score: q > 1 ? 60 : 40 });
  }
  if (!best && prices.length >= 2) {
    // The unit price may be misread ("£2589" for £23.89): take the amount after it as the net and
    // accept a quantity that divides it into whole pence, close to what the price looks like.
    const net = prices[1].value;
    for (const [k, q] of leadQtys.entries()) {
      const u = net / q;
      const pence = Math.abs(u * 100 - Math.round(u * 100)) < 1e-6;
      const nearPrinted = priceReadings(prices[0]).some((p) => p > 0 && u / p > 0.5 && u / p < 2);
      if (q > 1 && pence && nearPrinted) {
        consider({ quantity: q, unitCost: r2(u), score: 50 - k });
        break;
      }
    }
  }
  let checked = best !== null;
  if (!checked && wordy < 0.5) return null;
  if (!best) {
    // No arithmetic to go on: only trust lines whose amounts look like money.
    if (!prices.some((p) => /[.,]\d{2}\)?$/.test(p.text) || /[£$€]/.test(p.text))) return null;
    const q = leadQtys[0];
    if (q !== undefined && prices.length >= 2) {
      // qty, unit price, ..., line total: the second amount is usually the net for this qty.
      const net = prices[1].value;
      best = { quantity: q, unitCost: close(q * prices[0].value, net) ? prices[0].value : net / q, score: 0 };
    } else if (q !== undefined) best = { quantity: q, unitCost: prices[0].value / q, score: 0 };
    else if (prices.length === 1 || close(prices[0].value, prices[prices.length - 1].value)) best = { quantity: 1, unitCost: prices[0].value, score: 0 };
    else return null;
    checked = false;
  }
  const fit = best as Fit;
  if (!(fit.quantity > 0) || fit.quantity > 100000) return null;
  return {
    description,
    code,
    quantity: r3(fit.quantity),
    unitCost: r2(Math.max(0, fit.unitCost)),
    packSize: packSizeOf(description),
    checked,
    raw,
  };
}

/** How a delivery note counts the quantity; OCR often clips it ("15 Ca", "30 cia"). */
const NOTE_UNIT = /^(cases?|c[a-z]{1,2}|ea|each|units?|pcs?|pk|packs?|box(?:es)?|trays?|outers?|ctns?|cartons?|bags?|btls?|bottles?|kg)$/i;

/**
 * A line from a shipment or delivery note, which has no prices: "GG2503 DIFG Grab n Go Mango (40 x 25g) 15 Case".
 * Only a line that starts with a stock code and ends in a quantity and unit counts, so stray text doesn't.
 * The price is left at 0 for the reviewer (or taken from the matched item's cost).
 */
function parsePricelessLine(raw: string): ParsedLine | null {
  const line = raw.replace(/[|_[\]{}]+/g, " ").replace(/\s+/g, " ").trim();
  if (line.length < 8 || SKIP_LINE.test(line) || /\d[.,]\d{2}\b|[£$€]/.test(line)) return null;
  const tokens = line.split(" ");
  const code = tokens[0].replace(/[^A-Za-z0-9]+$/, "");
  if (!CODE_TOKEN.test(code) || /%/.test(code)) return null;
  // The quantity and unit come last, apart from a few specks OCR picked up beside the page.
  for (let i = tokens.length - 2; i >= 2 && tokens.length - i <= 5; i--) {
    if (!/^\d{1,4}$/.test(tokens[i]) || !NOTE_UNIT.test(tokens[i + 1].replace(/[^A-Za-z]/g, ""))) continue;
    const description = tokens.slice(1, i).join(" ").replace(/^[-*.#:;,\s]+|[-*.:;,\s]+$/g, "");
    const realWords = description.split(" ").filter((w) => /^[A-Za-z][A-Za-z'&.]{2,}$/.test(w.replace(/[,()]/g, "")) && /[aeiouy]/i.test(w));
    const quantity = Number(tokens[i]);
    if (realWords.length < 2 || !(quantity > 0)) return null;
    return { description, code: code.toUpperCase(), quantity, unitCost: 0, packSize: packSizeOf(description), checked: false, raw };
  }
  return null;
}

/** Share of tokens that look like real words (letters, a vowel, 3+ long) - low for OCR noise. */
function wordShare(text: string): number {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  return words.filter((w) => /^[A-Za-z][A-Za-z'&.]{2,}$/.test(w.replace(/[,()]/g, "")) && /[aeiouy]/i.test(w)).length / words.length;
}

/** A wrapped second line of a description ("Raspberry - 12x330ml") rather than anything else. */
function isContinuation(line: string): boolean {
  const t = line.replace(/[|_]+/g, " ").replace(/\s+/g, " ").trim();
  if (t.length < 2 || t.length > 60 || SKIP_LINE.test(t)) return false;
  if (/\d[.,]\d{2}\b/.test(t)) return false; // has a money amount
  const letters = (t.match(/[A-Za-z]/g) ?? []).length;
  if (letters < 2 || (t.match(/[A-Za-z0-9]/g) ?? []).length / t.replace(/\s/g, "").length <= 0.6) return false;
  // Pack sizes and codes ("24x40g") or mostly real words; not OCR noise.
  return /^[\d\sx×.,a-z-]+$/i.test(t) && /\d/.test(t) ? true : wordShare(t) >= 0.5;
}

export function parseInvoiceText(text: string, knownSuppliers: { id: string; name: string }[] = []): ParsedInvoice & {
  supplierId: string | null;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Letters only, so OCR splitting a name ("Bidf ood") still finds it.
  const letters = (v: string) => v.toLowerCase().replace(/[^a-z]/g, "");
  const flatText = letters(text);
  const supplier = knownSuppliers
    .filter((s) => letters(s.name).length >= 4 && flatText.includes(letters(s.name)))
    .sort((a, b) => b.name.length - a.name.length)[0];
  const supplierGuess =
    supplier?.name ??
    nameFromWebsite(text, lines) ??
    lines.slice(0, 8).find((l) => (l.match(/[A-Za-z]/g) ?? []).length >= 3 && wordShare(l) >= 0.5 && !/invoice|date|tel|page/i.test(l) && !DOC_TITLE.test(l)) ??
    null;

  const items: ParsedLine[] = [];
  // Lines without prices, as on a shipment or delivery note; used when they outnumber priced ones.
  const noteItems: ParsedLine[] = [];
  let last: ParsedLine | null = null;
  let wrapped = 0;
  for (const l of lines) {
    const priced = parseItemLine(l);
    const item = priced ?? parsePricelessLine(l);
    if (item) {
      (priced ? items : noteItems).push(item);
      last = item;
      wrapped = 0;
    } else if (last && wrapped < 2 && isContinuation(l)) {
      last.description = `${last.description} ${l.replace(/\s+/g, " ").trim()}`.replace(/\s+-\s*$/, "");
      last.packSize ??= packSizeOf(l);
      last.raw += `\n${l}`;
      wrapped++;
    } else {
      last = null;
    }
  }

  return dropNoise({
    invoiceNumber: findInvoiceNumber(text),
    invoiceDate: findDate(text),
    supplierGuess,
    supplierId: supplier?.id ?? null,
    ...saneTotals(findTotals(lines), items),
    lines: noteItems.length > items.length ? noteItems : items,
  });
}

/** A document's own title, never the supplier's name. */
const DOC_TITLE = /^(shipment|delivery|despatch|dispatch|packing|invoice|tax\s+invoice|credit|statement|remittance|pro\s*-?\s*forma|purchase|sales\s+order|order|goods)\b/i;
const MAIL_HOSTS = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|btinternet|aol|sky)$/i;

/**
 * The supplier's name from its website or email address: "delicious-ideas.com" finds
 * "Delicious Ideas Food Group" on the page, or else gives "Delicious Ideas".
 */
function nameFromWebsite(text: string, lines: string[]): string | null {
  const m = text.match(/(?:https?[:.]?\/\/|www\.|@)((?:[a-z0-9-]+\.)*?)([a-z0-9-]{3,})\.(?:co\.uk|org\.uk|com|uk|net|org|co)\b/i);
  if (!m || MAIL_HOSTS.test(m[2]) || /^www$/i.test(m[2])) return null;
  const words = m[2].split("-").filter((w) => /[a-z]/i.test(w));
  if (!words.length || words.join("").length < 4) return null;
  // Letter by letter, spaces optional: "ddcfoods" finds "DDC Foods" as well as "Ddcfoods".
  const chars = words.join("").replace(/[^a-z0-9]/gi, "").split("");
  const phrase = new RegExp(`(?<![A-Za-z0-9@.])${chars.join("[\\s&.-]?")}(?![A-Za-z0-9])`, "gi");
  for (const l of lines) {
    if (/https?|www|@/i.test(l)) continue;
    // Skip the web address itself, however OCR spaced it ("ddcfoods. co.uk").
    const hit = [...l.matchAll(phrase)].find((m) => !/^[.,]?\s*(co|com|uk|org|net)\b/i.test(l.slice(m.index! + m[0].length)));
    if (!hit) continue;
    // The name as printed, plus words that are part of a company name ("Food Group", "Ltd").
    const name = [hit[0].replace(/\s+/g, " ").trim()];
    for (const t of l.slice(hit.index! + hit[0].length).trim().split(/\s+/)) {
      if (!/^(foods?|group|ltd|limited|plc|llp|uk|wholesale|catering|distribution|services|supplies|direct|international|&|and|sons|co)\.?$/i.test(t)) break;
      name.push(t);
    }
    while (name.length > 1 && /^(&|and)$/i.test(name[name.length - 1])) name.pop();
    return name.join(" ");
  }
  return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}

/**
 * Drop lines that can't be items: an unchecked "line" whose amount is a printed total (footer text),
 * and unchecked lines when the cross-checked lines on their own already add up to the invoice.
 */
export function dropNoise<T extends ParsedInvoice>(p: T): T {
  const printed = [p.total, p.netTotal, p.vatTotal].filter((n): n is number => n !== null);
  let lines = p.lines.filter((l) => l.checked || !printed.some((n) => Math.abs(l.quantity * l.unitCost - n) < 0.015));
  const checked = lines.filter((l) => l.checked);
  if (checked.length < lines.length && linesCheck({ ...p, lines: checked }).matches) lines = checked;
  return lines.length === p.lines.length ? p : { ...p, lines };
}

/** What the lines add up to, and whether a printed total confirms it. */
export function linesCheck(p: ParsedInvoice) {
  const sum = r2(p.lines.reduce((s, l) => s + l.quantity * l.unitCost, 0));
  const near = (n: number | null) => n !== null && Math.abs(n - sum) <= 0.05;
  const matches = near(p.netTotal) ? "net" : near(p.total) ? "total" : null;
  return { sum, matches };
}

/** How alike two lines from different readings are: same price, same quantity, similar words. */
function lineSimilarity(a: ParsedLine, b: ParsedLine): number {
  return (
    (Math.abs(a.unitCost - b.unitCost) < 0.005 ? 2 : 0) +
    (a.quantity === b.quantity ? 1 : 0) +
    (Math.abs(a.quantity * a.unitCost - b.quantity * b.unitCost) < 0.015 ? 1 : 0) +
    2 * dice(a.description, b.description)
  );
}

/** How well a name reads: real words count for it, 1-2 letter fragments ("Cg", "AN") against it. */
function nameQuality(text: string): number {
  const words = text.split(/\s+/).filter(Boolean);
  const real = words.filter((w) => /^[A-Za-z][A-Za-z'&.]{2,}$/.test(w.replace(/[,()]/g, "")) && /[aeiouy]/i.test(w)).length;
  const scraps = words.filter((w) => /^[A-Za-z]{1,2}$/.test(w) && !/^(&|of|in|on|to|by|x)$/i.test(w)).length;
  return real - scraps * 0.5;
}

/** Two readings of one line: numbers from whichever was cross-checked, the name from whichever reads better. */
function mergePair(a: ParsedLine, b: ParsedLine): ParsedLine {
  const nums = a.checked || !b.checked ? a : b;
  const words = nameQuality(b.description) > nameQuality(a.description) ? b : a;
  return {
    ...nums,
    description: words.description,
    code: words.code ?? nums.code ?? (words === a ? b : a).code,
    packSize: packSizeOf(words.description) ?? nums.packSize ?? (words === a ? b : a).packSize,
    checked: a.checked || b.checked,
  };
}

/**
 * Line up the lines of two readings in invoice order (the same line can be misread differently in each)
 * and combine them. With addLines, cross-checked lines only the other reading found are added too.
 */
export function mergeLines(primary: ParsedLine[], other: ParsedLine[], addLines = true): ParsedLine[] {
  const MATCH = 1.8;
  const n = primary.length;
  const m = other.length;
  // Best total similarity aligning primary[i..] with other[j..], keeping order.
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const sim = lineSimilarity(primary[i], other[j]);
      dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], sim >= MATCH ? sim + dp[i + 1][j + 1] : 0);
    }
  }
  const out: ParsedLine[] = [];
  let [i, j] = [0, 0];
  while (i < n || j < m) {
    if (i < n && j < m) {
      const sim = lineSimilarity(primary[i], other[j]);
      if (sim >= MATCH && dp[i][j] === sim + dp[i + 1][j + 1]) {
        out.push(mergePair(primary[i++], other[j++]));
        continue;
      }
      if (dp[i][j] === dp[i + 1][j]) {
        out.push(primary[i++]);
        continue;
      }
      if (addLines && other[j].checked) out.push(other[j]);
      j++;
      continue;
    }
    if (i < n) out.push(primary[i++]);
    else {
      if (addLines && other[j].checked) out.push(other[j]);
      j++;
    }
  }
  return out;
}

/**
 * Combine two readings of the same photo. Totals are pooled; lines are lined up and merged, so a
 * quantity one reading lost and a name the other mangled both come out right. When one reading
 * already adds up to the printed total, its lines are kept as they are and only their names improved.
 */
export function bestReading<T extends ParsedInvoice>(a: T, b: T): T {
  const pool = { total: a.total ?? b.total, netTotal: a.netTotal ?? b.netTotal, vatTotal: a.vatTotal ?? b.vatTotal };
  // Prefer totals that agree with each other (net + VAT = total).
  for (const x of [a, b]) {
    if (x.total !== null && x.netTotal !== null && x.vatTotal !== null && Math.abs(x.netTotal + x.vatTotal - x.total) <= 0.05) {
      Object.assign(pool, { total: x.total, netTotal: x.netTotal, vatTotal: x.vatTotal });
    }
  }
  Object.assign(pool, withVat(pool));
  const rank = (lines: ParsedLine[]) => {
    const { matches } = linesCheck({ ...a, ...pool, lines });
    return (matches ? 1000 : 0) + lines.filter((l) => l.checked).length * 10 + lines.length;
  };
  const [first, second] = rank(b.lines) > rank(a.lines) ? [b, a] : [a, b];
  const firstAddsUp = Boolean(linesCheck({ ...first, ...pool }).matches);
  const merged = mergeLines(first.lines, second.lines, !firstAddsUp);
  const lines = rank(merged) >= rank(first.lines) ? merged : first.lines;
  const pick = <K extends keyof ParsedInvoice>(k: K) => (first[k] ?? second[k]) as T[K];
  return dropNoise({ ...first, ...pool, lines, invoiceNumber: pick("invoiceNumber"), invoiceDate: pick("invoiceDate"), supplierGuess: pick("supplierGuess") });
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

export function rankMatches<T extends MatchableItem>(description: string, items: T[], limit = 3) {
  return items
    .map((item) => ({ item, score: Math.round(scoreMatch(description, item) * 100) / 100 }))
    .filter((m) => m.score >= 0.35)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export const AUTO_MATCH_THRESHOLD = 0.6;
