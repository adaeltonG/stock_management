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
  KeyRound,
  Smartphone,
} from "lucide-react";
import useSWR from "swr";
import { ENTRIES_CHANGED } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/lib/types";
import { Spinner } from "./ui";
import { Mark } from "./Mark";
import { BuildingSwitcher } from "./BuildingSwitcher";
import { BuildingProvider, BuildingScope, useBuilding } from "@/lib/building";

type NavItem = { href: string; label: string; icon: typeof Package; min: Role };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Daily",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard, min: "STAFF" },
      { href: "/take", label: "Take stock out", icon: ScanLine, min: "STAFF" },
      { href: "/stock-take", label: "Stock take", icon: ClipboardCheck, min: "STAFF" },
      { href: "/items", label: "Items", icon: Package, min: "STAFF" },
      { href: "/staff", label: "Employee app", icon: Smartphone, min: "STAFF" },
    ],
  },
  {
    group: "Manage",
    items: [
      { href: "/stock-in", label: "Deliveries", icon: Truck, min: "MANAGER" },
      { href: "/movements", label: "Movements", icon: History, min: "MANAGER" },
      { href: "/reports", label: "Reports", icon: BarChart3, min: "MANAGER" },
    ],
  },
  {
    group: "Admin",
    items: [
      { href: "/users", label: "Users", icon: Users, min: "ADMIN" },
      { href: "/settings", label: "Settings", icon: Settings, min: "MANAGER" },
    ],
  },
];

export function Shell({ children }: { children: ReactNode }) {
  const { user, loading, logout, can } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    // Staff start in the employee app; the rest of the portal stays open to them.
    else if (user?.role === "STAFF" && pathname === "/") router.replace("/staff");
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

  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((n) => can(n.min)) })).filter((g) => g.items.length);
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const nav = (
    <nav className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 pt-2">
      {groups.map((g) => (
        <div key={g.group}>
          <p className="px-3 pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400">{g.group}</p>
          <div className="flex flex-col gap-0.5">
            {g.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "relative flex items-center gap-3 rounded-md px-3 py-2.5 text-[15px] transition-colors",
                    active
                      ? "bg-white font-medium text-gray-900 ring-1 ring-gray-200"
                      : "text-gray-600 hover:bg-gray-200/50 hover:text-gray-900",
                  )}
                >
                  {active && <span className="absolute inset-y-2 -left-3 w-[3px] rounded-r bg-brand-600" aria-hidden />}
                  <Icon className={clsx("size-[18px]", active ? "text-brand-700" : "text-gray-400")} strokeWidth={1.75} />
                  {label}
                  {href === "/stock-in" && <WaitingCount />}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const initials = user.name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const userBox = (
    <div className="border-t border-gray-200 p-3">
      <div className="flex items-center gap-3 px-3 py-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-700">{initials}</span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-gray-900">{user.name}</p>
          <p className="text-xs text-gray-500">{user.role.charAt(0) + user.role.slice(1).toLowerCase()}</p>
        </div>
      </div>
      <div className="mt-1 flex gap-1">
        <Link href="/account" className="flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm text-gray-600 hover:bg-gray-200/50 hover:text-gray-900">
          <KeyRound className="size-4" strokeWidth={1.75} /> Account
        </Link>
        <button onClick={logout} className="flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm text-gray-600 hover:bg-gray-200/50 hover:text-gray-900">
          <LogOut className="size-4" strokeWidth={1.75} /> Sign out
        </button>
      </div>
    </div>
  );

  const brand = (
    <div className="flex items-center gap-2.5 px-6 pb-4 pt-6">
      <Mark className="size-7" />
      <span className="text-[17px] font-semibold tracking-[-0.02em] text-gray-900">
        Stock <span className="font-normal text-gray-500">Manager</span>
      </span>
    </div>
  );

  const spinner = (
    <div className="flex min-h-screen items-center justify-center">
      <Spinner className="size-8" />
    </div>
  );

  return (
    <BuildingProvider fallback={spinner}>
      <div className="min-h-screen lg:pl-64 print:pl-0">
        {/* Desktop / iPad landscape sidebar */}
        <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-gray-200 bg-[#efece4] lg:flex">
          {brand}
          {nav}
          {userBox}
        </aside>

        {/* Mobile / iPad portrait top bar */}
        <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-gray-200 bg-[#efece4]/95 px-4 py-2.5 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2">
            <Mark className="size-6" />
            <span className="hidden font-semibold tracking-[-0.02em] text-gray-900 sm:inline">
              Stock <span className="font-normal text-gray-500">Manager</span>
            </span>
          </div>
          <BuildingSwitcher compact />
          <button onClick={() => setOpen(true)} className="rounded-md p-2 text-gray-700 hover:bg-gray-200/60" aria-label="Open menu">
            <Menu className="size-6" />
          </button>
        </header>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-gray-950/35" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-[#efece4] shadow-2xl">
              <div className="flex items-center justify-between pr-3">
                {brand}
                <button onClick={() => setOpen(false)} className="rounded-md p-2 text-gray-700 hover:bg-gray-200/60" aria-label="Close menu">
                  <X className="size-6" />
                </button>
              </div>
              {nav}
              {userBox}
            </aside>
          </div>
        )}


        {/* Desktop: building switcher, centred above every page */}
        <div className="no-print sticky top-0 z-20 hidden h-14 items-center justify-center border-b border-gray-200 bg-(--paper)/90 backdrop-blur lg:flex">
          <BuildingSwitcher />
        </div>

        <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:px-10 lg:py-9 print:max-w-none print:p-0">
          <BuildingScope>{children}</BuildingScope>
        </main>
      </div>
    </BuildingProvider>
  );
}

/** Deliveries sent by staff that wait for a manager, shown next to "Deliveries". */
function WaitingCount() {
  const { building } = useBuilding();
  // The building id in the key keeps each building's count apart; the API ignores it.
  const { data, mutate } = useSWR<{ total: number }>(`/stock-entries?status=WAITING&pageSize=1&b=${building.id}`, { refreshInterval: 60_000 });
  useEffect(() => {
    const refresh = () => void mutate();
    window.addEventListener(ENTRIES_CHANGED, refresh);
    return () => window.removeEventListener(ENTRIES_CHANGED, refresh);
  }, [mutate]);
  if (!data?.total) return null;
  return (
    <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900 tabular-nums" aria-label={`${data.total} waiting for approval`}>
      {data.total}
    </span>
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
