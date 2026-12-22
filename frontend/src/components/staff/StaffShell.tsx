"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Camera, History, KeyRound, LayoutDashboard, LogOut, ShoppingBasket, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { BuildingProvider, BuildingScope } from "@/lib/building";
import { Spinner } from "@/components/ui";
import { Mark } from "@/components/Mark";
import { BuildingSwitcher } from "@/components/BuildingSwitcher";
import { CartProvider } from "./cart";

const TABS = [
  { href: "/staff", label: "Take out", icon: ShoppingBasket },
  { href: "/staff/invoice", label: "Invoices", icon: Camera },
  { href: "/staff/today", label: "Today", icon: History },
];

/** Phone-first frame of the employee app: top bar, page, and tabs along the bottom. */
export function StaffShell({ children }: { children: ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, user, router, pathname]);

  const spinner = (
    <div className="flex min-h-dvh items-center justify-center">
      <Spinner className="size-8" />
    </div>
  );
  if (loading || !user) return spinner;

  const active = (href: string) => (href === "/staff" ? pathname === "/staff" : pathname.startsWith(href));
  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <BuildingProvider fallback={spinner}>
      <div className="staff-app min-h-dvh pb-[calc(4.25rem+env(safe-area-inset-bottom))]">
        <header className="sticky top-0 z-30 border-b border-gray-200 bg-[#efece4]/95 pt-[env(safe-area-inset-top)] backdrop-blur">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3">
            <Mark className="size-7 shrink-0" />
            <BuildingSwitcher compact />
            <button
              onClick={() => setMenu(true)}
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-700"
              aria-label="Account menu"
            >
              {initials}
            </button>
          </div>
        </header>

        <BuildingScope>
          <CartProvider>
            <main className="mx-auto max-w-5xl px-3 pb-6 pt-4 sm:px-5">{children}</main>
          </CartProvider>
        </BuildingScope>

        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto grid h-[4.25rem] max-w-md grid-cols-3">
            {TABS.map(({ href, label, icon: Icon }) => {
              const on = active(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={on ? "page" : undefined}
                  className={clsx("flex flex-col items-center justify-center gap-1 text-xs font-medium", on ? "text-brand-700" : "text-gray-500")}
                >
                  <span className={clsx("flex h-8 w-14 items-center justify-center rounded-full transition-colors", on && "bg-brand-100")}>
                    <Icon className="size-[22px]" strokeWidth={on ? 2.25 : 1.75} />
                  </span>
                  {label}
                </Link>
              );
            })}
          </div>
        </nav>

        {menu && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-gray-950/35 sm:items-center" onClick={() => setMenu(false)}>
            <div className="w-full max-w-sm rounded-t-xl bg-white p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between px-3 py-2">
                <div>
                  <p className="font-semibold">{user.name}</p>
                  <p className="text-sm text-gray-500">{user.email}</p>
                </div>
                <button onClick={() => setMenu(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
                  <X className="size-5" />
                </button>
              </div>
              <MenuLink href="/account" icon={KeyRound} label="Change password" />
              <MenuLink href="/" icon={LayoutDashboard} label="Open the full site" />
              <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-3.5 text-left font-medium text-red-700 hover:bg-red-50">
                <LogOut className="size-5" /> Sign out
              </button>
            </div>
          </div>
        )}
      </div>
    </BuildingProvider>
  );
}

function MenuLink({ href, icon: Icon, label }: { href: string; icon: typeof KeyRound; label: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-lg px-3 py-3.5 font-medium text-gray-800 hover:bg-gray-50">
      <Icon className="size-5 text-gray-500" /> {label}
    </Link>
  );
}
