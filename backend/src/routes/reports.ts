import { Router } from "express";
import { param, q, qDate } from "../lib/http.js";
import { requireRole } from "../middleware/auth.js";
import { REPORTS, getReport } from "../services/reports.js";
import { reportToCsv, reportToPdf } from "../services/reportRender.js";

export const reportsRouter = Router();
reportsRouter.use(requireRole("MANAGER"));

reportsRouter.get("/", (_req, res) => {
  res.json({
    reports: REPORTS.map(({ key, title, description, params }) => ({ key, title, description, params })),
  });
});

reportsRouter.get("/:key", async (req, res) => {
  const def = getReport(param(req, "key"));
  const report = await def.build({
    from: qDate(req, "from"),
    to: qDate(req, "to", true),
    categoryId: q(req, "categoryId"),
    supplierId: q(req, "supplierId"),
    type: q(req, "type"),
    stockTakeId: q(req, "stockTakeId"),
  });
  const format = q(req, "format") ?? "json";
  const fileBase = `${report.key}-${new Date().toISOString().slice(0, 10)}`;
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${fileBase}.csv"`);
    return res.send(reportToCsv(report));
  }
  if (format === "pdf") {
    const pdf = await reportToPdf(report);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileBase}.pdf"`);
    return res.send(pdf);
  }
  res.json({ report });
});
