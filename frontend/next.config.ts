import type { NextConfig } from "next";

// In development the browser talks to Next.js, which forwards /api to the Express backend.
// In production a reverse proxy (Caddy or nginx) sends /api straight to the backend.
const backend = process.env.BACKEND_URL ?? "http://localhost:4000";

// Set to e.g. "/stock" to serve the app under a path of a shared domain. Fixed at build time.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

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
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
