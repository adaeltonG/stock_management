import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/lib/auth";
import { withBase } from "@/lib/base";
import { Providers } from "@/components/Providers";
import { StaffShell } from "@/components/staff/StaffShell";

// The base path is added by hand: these links are not routed through Next's <Link>.
export const metadata: Metadata = {
  title: "Stock · Employee app",
  manifest: withBase("/staff/app.webmanifest"),
  appleWebApp: { capable: true, title: "Stock", statusBarStyle: "default" },
  icons: { apple: withBase("/icons/apple-touch-icon.png") },
};

export const viewport: Viewport = {
  themeColor: "#efece4",
  viewportFit: "cover",
};

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <AuthProvider>
        <StaffShell>{children}</StaffShell>
      </AuthProvider>
    </Providers>
  );
}
