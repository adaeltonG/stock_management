import "dotenv/config";
import path from "node:path";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const isProd = process.env.NODE_ENV === "production";

export const config = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET", isProd ? undefined : "dev-only-secret-change-me"),
  // How long a sign-in lasts before the user has to sign in again.
  sessionHours: Math.max(1, Number(process.env.SESSION_HOURS ?? 12) || 12),
  // Set COOKIE_SECURE=true when the site is served over HTTPS.
  cookieSecure: process.env.COOKIE_SECURE === "true",
  // Limits the login cookie to this app when it shares a domain with others, e.g. /stock.
  cookiePath: process.env.COOKIE_PATH || "/",
  uploadDir: path.resolve(process.env.UPLOAD_DIR ?? "./uploads"),
  tessdataDir: path.resolve(process.env.TESSDATA_DIR ?? "./tessdata"),
  corsOrigin: process.env.CORS_ORIGIN, // only needed if frontend is on another origin
};

if (isProd && config.jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters in production");
}
