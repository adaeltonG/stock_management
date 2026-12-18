import ExcelJS from "exceljs";
import { parse as parseCsv } from "csv-parse/sync";
import { badRequest } from "../lib/http.js";
import { parseNumber } from "./invoiceParser.js";

export const IMPORT_FIELDS = [
  "sku",
  "name",
  "barcode",
  "description",
  "category",
  "unit",
  "supplier",
  "costPrice",
  "quantity",
  "reorderLevel",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const FIELD_LABELS: Record<ImportField, string> = {
  sku: "SKU",
  name: "Name",
  barcode: "Barcode",
  description: "Description",
  category: "Category",
  unit: "Unit",
  supplier: "Supplier",
  costPrice: "Cost Price",
  quantity: "Quantity",
  reorderLevel: "Reorder Level",
};

const ALIASES: Record<ImportField, string[]> = {
  sku: ["sku", "code", "itemcode", "productcode", "stockcode", "ref", "reference", "article", "articleno", "partno", "partnumber"],
  name: ["name", "item", "itemname", "product", "productname", "stockitem", "title"],
  barcode: ["barcode", "ean", "ean13", "upc", "gtin", "barcodenumber"],
  description: ["description", "desc", "details", "notes"],
  category: ["category", "group", "type", "department", "productgroup", "class"],
  unit: ["unit", "uom", "unitofmeasure", "measure", "units", "packsize"],
  supplier: ["supplier", "vendor", "suppliername", "vendorname"],
  costPrice: ["cost", "costprice", "unitcost", "price", "buyprice", "purchaseprice", "unitprice"],
  quantity: ["quantity", "qty", "stock", "onhand", "qtyonhand", "currentstock", "stocklevel", "count", "instock"],
  reorderLevel: ["reorderlevel", "reorder", "min", "minimum", "minstock", "minimumstock", "par", "parlevel", "reorderpoint"],
};

const normHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export type RawTable = { headers: string[]; rows: string[][] };

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((r) => r.text).join("");
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("text" in value) return String(value.text);
    if ("error" in value) return "";
    return "";
  }
  return String(value);
}

export async function readExcel(buffer: Buffer): Promise<RawTable> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw badRequest("Could not read that Excel file. Please save it as .xlsx and try again.");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badRequest("The spreadsheet is empty");
  const all: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) values.push(cellText(row.getCell(c).value).trim());
    all.push(values);
  });
  return toTable(all);
}

export function readCsv(text: string): RawTable {
  const records = parseCsv(text.replace(/^\uFEFF/, ""), {
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
    delimiter: [",", ";", "\t"],
  }) as string[][];
  return toTable(records);
}

function toTable(all: string[][]): RawTable {
  const firstIdx = all.findIndex((r) => r.some((c) => c !== ""));
  if (firstIdx === -1) throw badRequest("The spreadsheet is empty");
  const headers = all[firstIdx].map((h) => h.trim());
  const rows = all.slice(firstIdx + 1).filter((r) => r.some((c) => c !== ""));
  return { headers, rows };
}

/** Accepts a normal Google Sheets link and fetches it as CSV (sheet must be shared "anyone with the link"). */
export async function readGoogleSheet(url: string): Promise<RawTable> {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw badRequest("That doesn't look like a valid link");
  }
  if (parsed.hostname !== "docs.google.com") throw badRequest("Please paste a docs.google.com spreadsheet link");
  const id = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/)?.[1];
  if (!id) throw badRequest("Could not find the spreadsheet ID in that link");
  const gid = parsed.searchParams.get("gid") ?? parsed.hash.match(/gid=(\d+)/)?.[1] ?? "0";
  const exportUrl = `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${encodeURIComponent(gid)}`;
  const res = await fetch(exportUrl, { redirect: "follow", signal: AbortSignal.timeout(20_000) });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || type.includes("text/html")) {
    throw badRequest(
      'Could not open that Google Sheet. In Google Sheets click Share → General access → "Anyone with the link" (Viewer), then try again.',
    );
  }
  return readCsv(await res.text());
}

export function detectMapping(headers: string[]): Partial<Record<ImportField, number>> {
  const mapping: Partial<Record<ImportField, number>> = {};
  const normalized = headers.map(normHeader);
  for (const field of IMPORT_FIELDS) {
    const idx = normalized.findIndex((h, i) => ALIASES[field].includes(h) && !Object.values(mapping).includes(i));
    if (idx >= 0) mapping[field] = idx;
  }
  // If there's no name column but there is a description, use that as the name.
  if (mapping.name === undefined && mapping.description !== undefined) {
    mapping.name = mapping.description;
    delete mapping.description;
  }
  return mapping;
}

export interface ImportRow {
  sku: string | null;
  name: string;
  barcode: string | null;
  description: string | null;
  category: string | null;
  unit: string | null;
  supplier: string | null;
  costPrice: number | null;
  quantity: number | null;
  reorderLevel: number | null;
}

export function normalizeRow(cells: Record<string, unknown>): { row: ImportRow; errors: string[] } {
  const errors: string[] = [];
  const str = (k: ImportField) => {
    const v = cells[k];
    const s = v === null || v === undefined ? "" : String(v).trim();
    return s === "" ? null : s;
  };
  const numeric = (k: ImportField) => {
    const s = str(k);
    if (s === null) return null;
    const n = parseNumber(s);
    if (n === null || n < 0) {
      errors.push(`${FIELD_LABELS[k]} "${s}" is not a valid number`);
      return null;
    }
    return n;
  };
  const name = str("name");
  if (!name) errors.push("Name is missing");
  let barcode = str("barcode");
  // Excel often turns long barcodes into scientific notation, e.g. 6.0012E+12
  if (barcode && /e\+/i.test(barcode)) {
    errors.push(`Barcode "${barcode}" was converted to scientific notation by Excel; format that column as text`);
    barcode = null;
  }
  if (barcode?.endsWith(".0")) barcode = barcode.slice(0, -2);
  return {
    row: {
      sku: str("sku"),
      name: name ?? "",
      barcode,
      description: str("description"),
      category: str("category"),
      unit: str("unit"),
      supplier: str("supplier"),
      costPrice: numeric("costPrice"),
      quantity: numeric("quantity"),
      reorderLevel: numeric("reorderLevel"),
    },
    errors,
  };
}

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Items");
  ws.columns = IMPORT_FIELDS.map((f) => ({
    header: FIELD_LABELS[f],
    key: f,
    width: f === "name" || f === "description" ? 32 : 16,
    style: f === "barcode" || f === "sku" ? { numFmt: "@" } : {},
  }));
  ws.addRow({
    sku: "ITM-00001",
    name: "Coca-Cola 330ml can",
    barcode: "5449000000996",
    description: "24 per case",
    category: "Drinks",
    unit: "can",
    supplier: "ABC Wholesalers",
    costPrice: 0.65,
    quantity: 48,
    reorderLevel: 24,
  });
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF15803D" } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
