import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { requireAuth } from "./middleware/auth.js";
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
api.get("/health", async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});
api.use("/auth", authRouter);
api.use(requireAuth);
api.use("/dashboard", dashboardRouter);
api.use("/users", usersRouter);
api.use("/categories", categoriesRouter);
api.use("/suppliers", suppliersRouter);
api.use("/items", itemsRouter);
api.use("/movements", movementsRouter);
api.use("/stock-entries", stockEntriesRouter);
api.use("/stock-takes", stockTakesRouter);
api.use("/imports", importsRouter);
api.use("/reports", reportsRouter);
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
