"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import {
  LayoutDashboard,
  Package,
  ScanLine,
  Truck,
  ClipboardCheck,
  History,
  BarChart3,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  Boxes,
  KeyRound,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/lib/types";
import { Spinner } from "./ui";

const NAV: { href: string; label: string; icon: typeof Package; min: Role }[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, min: "STAFF" },
  { href: "/take", label: "Take Stock Out", icon: ScanLine, min: "STAFF" },
  { href: "/stock-take", label: "Stock Take", icon: ClipboardCheck, min: "STAFF" },
  { href: "/items", label: "Items", icon: Package, min: "STAFF" },
  { href: "/stock-in", label: "Stock In", icon: Truck, min: "MANAGER" },
  { href: "/movements", label: "Movements", icon: History, min: "MANAGER" },
  { href: "/reports", label: "Reports", icon: BarChart3, min: "MANAGER" },
  { href: "/users", label: "Users", icon: Users, min: "ADMIN" },
  { href: "/settings", label: "Settings", icon: Settings, min: "MANAGER" },
];

export function Shell({ children }: { children: ReactNode }) {
  const { user, loading, logout, can } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, user, router, pathname]);

  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="size-8" />
      </div>
    );
  }

  const links = NAV.filter((n) => can(n.min));
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const nav = (
    <nav className="flex flex-1 flex-col gap-1 px-3">
      {links.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={clsx(
            "flex items-center gap-3 rounded-lg px-3 py-3 text-[15px] font-medium transition-colors",
            isActive(href) ? "bg-white/15 text-white" : "text-brand-100 hover:bg-white/10 hover:text-white",
          )}
        >
          <Icon className="size-5" />
          {label}
        </Link>
      ))}
    </nav>
  );

  const userBox = (
    <div className="border-t border-white/10 p-3">
      <div className="px-3 pb-2">
        <p className="truncate text-sm font-semibold text-white">{user.name}</p>
        <p className="text-xs text-brand-200">{user.role.charAt(0) + user.role.slice(1).toLowerCase()}</p>
      </div>
      <Link href="/account" className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-brand-100 hover:bg-white/10 hover:text-white">
        <KeyRound className="size-4" /> My account
      </Link>
      <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-brand-100 hover:bg-white/10 hover:text-white">
        <LogOut className="size-4" /> Sign out
      </button>
    </div>
  );

  const brand = (
    <div className="flex items-center gap-2.5 px-6 py-5">
      <div className="flex size-9 items-center justify-center rounded-lg bg-white/15">
        <Boxes className="size-5 text-white" />
      </div>
      <span className="text-lg font-bold text-white">Stock Manager</span>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64 print:pl-0">
      {/* Desktop / iPad landscape sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-brand-900 lg:flex">
        {brand}
        {nav}
        {userBox}
      </aside>

      {/* Mobile / iPad portrait top bar */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between bg-brand-900 px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2 text-white">
          <Boxes className="size-5" />
          <span className="font-bold">Stock Manager</span>
        </div>
        <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-white hover:bg-white/10" aria-label="Open menu">
          <Menu className="size-6" />
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-brand-900">
            <div className="flex items-center justify-between pr-3">
              {brand}
              <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-white hover:bg-white/10" aria-label="Close menu">
                <X className="size-6" />
              </button>
            </div>
            {nav}
            {userBox}
          </aside>
        </div>
      )}

      <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

/** Hide a page from roles below `min`. */
export function RequireRole({ min, children }: { min: Role; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(min)) {
    return (
      <div className="py-20 text-center text-gray-500">
        <p className="font-semibold text-gray-700">You don&apos;t have access to this page.</p>
        <p className="mt-1 text-sm">Ask an administrator if you need it.</p>
      </div>
    );
  }
  return <>{children}</>;
}
