import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { rateLimit } from "express-rate-limit";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { requireAuth, requireRole } from "./middleware/auth.js";
import { auditRouter } from "./routes/audit.js";
import { requireBuilding } from "./middleware/building.js";
import { buildingsRouter } from "./routes/buildings.js";
import { errorHandler } from "./middleware/error.js";
import { authRouter } from "./routes/auth.js";
import { usersRouter } from "./routes/users.js";
import { categoriesRouter, suppliersRouter } from "./routes/lookups.js";
import { itemsRouter } from "./routes/items.js";
import { movementsRouter } from "./routes/movements.js";
import { stockEntriesRouter } from "./routes/stockEntries.js";
import { stockTakesRouter } from "./routes/stockTakes.js";
import { importsRouter } from "./routes/imports.js";
import { reportsRouter } from "./routes/reports.js";
import { dashboardRouter } from "./routes/dashboard.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: "same-origin" } }));
if (config.corsOrigin) app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(express.json({ limit: "10mb" }));
app.use(cookieParser());
app.use(morgan(config.isProd ? "combined" : "dev"));

const api = express.Router();
// Flood protection per network address. Generous, because a whole office shares one address.
api.use(
  rateLimit({
    windowMs: 5 * 60_000,
    limit: 3000,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: "Too many requests from this network. Wait a few minutes and try again." });
    },
  }),
);
api.get("/health", async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});
api.use("/auth", authRouter);
api.use(requireAuth);
// Shared across buildings
api.use("/buildings", buildingsRouter);
api.use("/users", usersRouter);
api.use("/categories", categoriesRouter);
api.use("/audit", requireRole("ADMIN"), auditRouter);
api.use("/suppliers", suppliersRouter);
// Scoped to the building picked in the switcher
api.use("/dashboard", requireBuilding, dashboardRouter);
api.use("/items", requireBuilding, itemsRouter);
api.use("/movements", requireBuilding, movementsRouter);
api.use("/stock-entries", requireBuilding, stockEntriesRouter);
api.use("/stock-takes", requireBuilding, stockTakesRouter);
api.use("/imports", requireBuilding, importsRouter);
api.use("/reports", requireBuilding, reportsRouter);
api.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use("/api", api);
app.use(errorHandler);

const server = app.listen(config.port, () => {
  console.log(`Stock API listening on port ${config.port}`);
});

const shutdown = async () => {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
