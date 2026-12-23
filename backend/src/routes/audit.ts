import { Router, type Request } from "express";
import { stringify } from "csv-stringify/sync";
import { prisma, Prisma } from "../db.js";
import { q, qDate, qInt } from "../lib/http.js";

/** The audit log: who did what and when. Admins only (mounted behind requireRole("ADMIN")). */
export const auditRouter = Router();

function where(req: Request): Prisma.AuditLogWhereInput {
  const search = q(req, "q");
  const group = q(req, "group"); // "auth", "user", "item", ... (the part before the dot)
  const userId = q(req, "userId");
  const from = qDate(req, "from");
  const to = qDate(req, "to", true);
  return {
    ...(group ? { action: { startsWith: `${group}.` } } : {}),
    ...(userId ? { userId } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(search
      ? {
          OR: [
            { summary: { contains: search, mode: "insensitive" } },
            { actorName: { contains: search, mode: "insensitive" } },
            { ip: { contains: search } },
          ],
        }
      : {}),
  };
}

auditRouter.get("/", async (req, res) => {
  const page = qInt(req, "page", 1);
  const pageSize = qInt(req, "pageSize", 50, 200);
  const filter = where(req);
  const [total, entries, users] = await Promise.all([
    prisma.auditLog.count({ where: filter }),
    prisma.auditLog.findMany({
      where: filter,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { id: true, createdAt: true, actorName: true, action: true, entity: true, entityId: true, summary: true, details: true, ip: true, userId: true },
    }),
    prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  res.json({ entries, total, page, pageSize, users });
});

/** The filtered log as a spreadsheet (CSV), up to 50,000 rows. */
auditRouter.get("/export.csv", async (req, res) => {
  const entries = await prisma.auditLog.findMany({
    where: where(req),
    orderBy: { createdAt: "desc" },
    take: 50_000,
    select: { createdAt: true, actorName: true, action: true, summary: true, ip: true, details: true },
  });
  const csv = stringify(
    entries.map((e) => [e.createdAt.toISOString(), e.actorName ?? "", e.action, e.summary, e.ip ?? "", e.details ? JSON.stringify(e.details) : ""]),
    { header: true, columns: ["When (UTC)", "Who", "Action", "What happened", "IP address", "Details"] },
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});
