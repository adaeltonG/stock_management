import type { NextConfig } from "next";

// In development the browser talks to Next.js, which forwards /api to the Express backend.
// In production a reverse proxy (Caddy or nginx) sends /api straight to the backend.
const backend = process.env.BACKEND_URL ?? "http://localhost:4000";

// Set to e.g. "/stock" to serve the app under a path of a shared domain. Fixed at build time.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const isDev = process.env.NODE_ENV === "development";

/**
 * Security headers for every page (the API sets its own). Inline scripts stay allowed because
 * Next.js needs them unless every page is rendered per request with a nonce.
 * React needs eval only in development; the camera is allowed for barcode scanning on this site only.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  output: "standalone",
  basePath,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    // Pages only: /api answers come from the backend, which sends its own headers.
    return [{ source: "/((?!api/).*)", headers: securityHeaders }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
