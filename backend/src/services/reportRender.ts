import PDFDocument from "pdfkit";
import { stringify } from "csv-stringify/sync";
import type { ColumnFormat, Report } from "./reports.js";

const CURRENCY = process.env.CURRENCY_SYMBOL || "£";

// Dates as in the app: 22/12/2026 and 22/12/2026 13:48, in UK time whatever the server's clock is set to.
const REPORT_TZ = process.env.REPORT_TIMEZONE || "Europe/London";
const ukDate = new Intl.DateTimeFormat("en-GB", { timeZone: REPORT_TZ, day: "2-digit", month: "2-digit", year: "numeric" });
const ukDateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: REPORT_TZ,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatValue(value: unknown, format: ColumnFormat = "text"): string {
  if (value === null || value === undefined || value === "") return "";
  switch (format) {
    case "money":
      return `${CURRENCY}${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case "number":
      return Number(value).toLocaleString("en-US", { maximumFractionDigits: 3 });
    case "date":
      return ukDate.format(new Date(String(value)));
    case "datetime":
      return ukDateTime.format(new Date(String(value))).replace(",", "");
    default:
      return String(value);
  }
}

export function reportToCsv(report: Report): string {
  // Raw numbers in CSV so spreadsheets can do maths on them.
  const header = report.columns.map((c) => c.label);
  const rows = report.rows.map((r) =>
    report.columns.map((c) => {
      const v = r[c.key];
      if (v === null || v === undefined) return "";
      if (c.format === "datetime") return String(v).slice(0, 16).replace("T", " ");
      if (c.format === "date") return String(v).slice(0, 10);
      return v;
    }),
  );
  return "\uFEFF" + stringify([header, ...rows]); // BOM so Excel opens UTF-8 correctly
}

const GREEN = "#15803d";
const GREEN_LIGHT = "#f0fdf4";
const GREY = "#6b7280";

export function reportToPdf(report: Report): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: report.landscape ? "landscape" : "portrait",
      margins: { top: 40, bottom: 40, left: 36, right: 36 },
      bufferPages: true,
      info: { Title: report.title },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = doc.page.margins.left;
    const usable = doc.page.width - left - doc.page.margins.right;
    const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 20;

    // Title block
    doc.rect(0, 0, doc.page.width, 6).fill(GREEN);
    doc.fillColor(GREEN).font("Helvetica-Bold").fontSize(18).text(report.title, left, 24, { width: usable });
    doc.fillColor(GREY).font("Helvetica").fontSize(9).text(report.subtitle, { width: usable });
    doc.moveDown(0.6);

    // Summary chips
    if (report.summary.length) {
      const y = doc.y;
      const chipW = Math.min(170, usable / report.summary.length - 8);
      report.summary.forEach((s, i) => {
        const x = left + i * (chipW + 8);
        doc.roundedRect(x, y, chipW, 34, 4).fill(GREEN_LIGHT);
        doc.fillColor(GREY).font("Helvetica").fontSize(7.5).text(s.label.toUpperCase(), x + 8, y + 6, { width: chipW - 16 });
        doc
          .fillColor("#111827")
          .font("Helvetica-Bold")
          .fontSize(11)
          .text(typeof s.value === "number" ? formatValue(s.value, s.format ?? "number") : s.value, x + 8, y + 17, {
            width: chipW - 16,
          });
      });
      doc.y = y + 46;
    }

    // Table
    const totalWeight = report.columns.reduce((s, c) => s + (c.width ?? 1), 0);
    const widths = report.columns.map((c) => ((c.width ?? 1) / totalWeight) * usable);
    const fontSize = report.columns.length > 7 ? 7.5 : 8.5;
    const pad = 4;

    const drawHeader = () => {
      const y = doc.y;
      doc.rect(left, y, usable, 18).fill(GREEN);
      let x = left;
      doc.font("Helvetica-Bold").fontSize(fontSize).fillColor("#ffffff");
      report.columns.forEach((c, i) => {
        doc.text(c.label, x + pad, y + 5, { width: widths[i] - pad * 2, align: c.align ?? "left", lineBreak: false, ellipsis: true });
        x += widths[i];
      });
      doc.y = y + 18;
    };

    drawHeader();
    doc.font("Helvetica").fontSize(fontSize);
    if (report.rows.length === 0) {
      doc.moveDown(1).fillColor(GREY).text("No data for the selected filters.", left, doc.y, { width: usable, align: "center" });
    }
    report.rows.forEach((row, idx) => {
      const cells = report.columns.map((c) => formatValue(row[c.key], c.format));
      const heights = cells.map((t, i) => doc.heightOfString(t || " ", { width: widths[i] - pad * 2 }));
      const h = Math.max(...heights) + pad * 2;
      if (doc.y + h > bottomLimit()) {
        doc.addPage();
        doc.y = doc.page.margins.top;
        drawHeader();
        doc.font("Helvetica").fontSize(fontSize);
      }
      const y = doc.y;
      if (idx % 2 === 1) doc.rect(left, y, usable, h).fill(GREEN_LIGHT);
      let x = left;
      doc.fillColor("#111827");
      cells.forEach((t, i) => {
        const col = report.columns[i];
        const negative = (col.format === "number" || col.format === "money") && Number(row[col.key]) < 0;
        doc.fillColor(negative ? "#b91c1c" : "#111827");
        doc.text(t, x + pad, y + pad, { width: widths[i] - pad * 2, align: col.align ?? "left" });
        x += widths[i];
      });
      doc.y = y + h;
    });

    // Footer with page numbers
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0; // stop pdfkit adding a page for the footer line
      const y = doc.page.height - bottomMargin + 8;
      doc.font("Helvetica").fontSize(7.5).fillColor(GREY);
      doc.text(`Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`, left, y, { width: usable / 2, lineBreak: false });
      doc.text(`Page ${i - range.start + 1} of ${range.count}`, left + usable / 2, y, { width: usable / 2, align: "right", lineBreak: false });
      doc.page.margins.bottom = bottomMargin;
    }
    doc.end();
  });
}
