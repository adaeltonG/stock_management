import { BASE_PATH } from "@/lib/base";

export const dynamic = "force-static";

/** Lets staff add the employee app to their home screen; it opens straight on Take out. */
export function GET() {
  return Response.json(
    {
      name: "Stock",
      short_name: "Stock",
      description: "Take stock out and scan invoices",
      start_url: `${BASE_PATH}/staff`,
      scope: `${BASE_PATH}/`,
      display: "standalone",
      orientation: "portrait",
      background_color: "#f4f2ec",
      theme_color: "#efece4",
      icons: [
        { src: `${BASE_PATH}/icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: `${BASE_PATH}/icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: `${BASE_PATH}/icons/icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
