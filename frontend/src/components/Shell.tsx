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
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import useSWR from "swr";
import { ENTRIES_CHANGED } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/lib/types";
import { Spinner } from "./ui";
import { Mark } from "./Mark";
import { BuildingSwitcher } from "./BuildingSwitcher";
import { useToast } from "./toast";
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

const SIDEBAR_KEY = "stock_sidebar";

export function Shell({ children }: { children: ReactNode }) {
  const { user, loading, logout, can } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Desktop sidebar folded to icons; remembered on this computer.
  const [collapsed, setCollapsed] = useState(() => typeof window !== "undefined" && localStorage.getItem(SIDEBAR_KEY) === "collapsed");
  const toggleCollapsed = () => {
    const next = !collapsed;
    localStorage.setItem(SIDEBAR_KEY, next ? "collapsed" : "open");
    setCollapsed(next);
  };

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

  /** The menu; `rail` is the collapsed desktop sidebar: icons only, names on hover. */
  const navFor = (rail: boolean) => (
    <nav className={clsx("flex flex-1 flex-col overflow-y-auto pt-2 short:pt-1", rail ? "gap-2 px-2" : "gap-5 px-3 short:gap-3")}>
      {groups.map((g, gi) => (
        <div key={g.group}>
          {rail ? (
            gi > 0 && <div className="mx-2 mb-2 border-t border-gray-300/70" aria-hidden />
          ) : (
            <p className="px-3 pb-1.5 short:pb-1 text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400">{g.group}</p>
          )}
          <div className="flex flex-col gap-0.5">
            {g.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  title={rail ? label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "relative flex items-center rounded-md transition-colors",
                    rail ? "justify-center py-2.5 short:py-2" : "gap-3 px-3 py-2.5 text-[15px] short:py-1.5 short:text-sm",
                    active
                      ? "bg-white font-medium text-gray-900 ring-1 ring-gray-200"
                      : "text-gray-600 hover:bg-gray-200/50 hover:text-gray-900",
                  )}
                >
                  {active && <span className={clsx("absolute inset-y-2 w-[3px] rounded-r bg-brand-600", rail ? "-left-2" : "-left-3")} aria-hidden />}
                  <Icon className={clsx("size-[18px]", active ? "text-brand-700" : "text-gray-400")} strokeWidth={1.75} />
                  <span className={rail ? "sr-only" : undefined}>{label}</span>
                  {href === "/stock-in" && <WaitingCount dot={rail} />}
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

  const avatar = (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-700" title={user.name}>
      {initials}
    </span>
  );
  const iconLink = "rounded-md p-2 text-gray-500 hover:bg-gray-200/50 hover:text-gray-900";
  const accountLink = (
    <Link href="/account" title="Account" aria-label="Account" className={iconLink}>
      <KeyRound className="size-[18px]" strokeWidth={1.75} />
    </Link>
  );
  const signOut = (
    <button onClick={logout} title="Sign out" aria-label="Sign out" className={iconLink}>
      <LogOut className="size-[18px]" strokeWidth={1.75} />
    </button>
  );

  const userBox = (
    <div className="border-t border-gray-200 p-3 short:py-2">
      <div className="flex items-center gap-3 pl-2">
        {avatar}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900">{user.name}</p>
          <p className="text-xs text-gray-500">{user.role.charAt(0) + user.role.slice(1).toLowerCase()}</p>
        </div>
        {accountLink}
        {signOut}
      </div>
    </div>
  );

  const railUserBox = (
    <div className="flex flex-col items-center gap-1 border-t border-gray-200 px-2 py-3 short:py-2">
      {avatar}
      {accountLink}
      {signOut}
    </div>
  );

  const brand = (
    <div className="flex items-center gap-2.5 px-6 pb-4 pt-6 short:pb-3 short:pt-4">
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

  const railButton = "rounded-md p-2 text-gray-500 hover:bg-gray-200/60 hover:text-gray-900";

  return (
    <BuildingProvider fallback={spinner}>
      <div className={clsx("min-h-screen print:pl-0", collapsed ? "lg:pl-16" : "lg:pl-60")}>
        {/* Desktop / iPad landscape sidebar; folds to an icon rail to give pages more room */}
        <aside
          className={clsx(
            "no-print fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-gray-200 bg-[#efece4] lg:flex",
            collapsed ? "w-16" : "w-60",
          )}
        >
          {collapsed ? (
            <>
              <div className="flex flex-col items-center gap-1 pb-3 pt-5 short:pt-4">
                <Mark className="size-7" />
                <button onClick={toggleCollapsed} title="Expand menu" aria-label="Expand menu" className={clsx(railButton, "mt-1")}>
                  <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} />
                </button>
              </div>
              <RailBuildings />
              {navFor(true)}
              {railUserBox}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between pr-3">
                {brand}
                <button onClick={toggleCollapsed} title="Collapse menu" aria-label="Collapse menu" className={railButton}>
                  <PanelLeftClose className="size-[18px]" strokeWidth={1.75} />
                </button>
              </div>
              <div className="px-3 pb-4 short:pb-3">
                <BuildingSwitcher compact wide />
              </div>
              {navFor(false)}
              {userBox}
            </>
          )}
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
              {navFor(false)}
              {userBox}
            </aside>
          </div>
        )}

        <main className="mx-auto max-w-[1600px] p-4 sm:p-6 lg:px-8 lg:py-7 lg:short:py-5 print:max-w-none print:p-0">
          <BuildingScope>{children}</BuildingScope>
        </main>
      </div>
    </BuildingProvider>
  );
}

/** Building switcher for the collapsed sidebar: one small button per building, full name on hover. */
function RailBuildings() {
  const { building, buildings, locked, colorOf, setBuilding } = useBuilding();
  const toast = useToast();
  const list = locked || buildings.length < 2 ? [building] : buildings;
  return (
    <div role="radiogroup" aria-label="Building" className="flex flex-col items-center gap-1 px-2 pb-3">
      {list.map((b) => {
        const active = b.id === building.id;
        return (
          <button
            key={b.id}
            role="radio"
            aria-checked={active}
            aria-label={b.name}
            title={b.name}
            onClick={() => {
              if (active) return;
              setBuilding(b.id);
              toast(`Switched to ${b.name}`);
            }}
            className={clsx(
              "flex h-8 w-11 items-center justify-center gap-1 rounded-md text-[11px] font-semibold transition",
              active ? "bg-gray-900 text-white" : "bg-white text-gray-600 ring-1 ring-gray-300 hover:bg-gray-100",
            )}
          >
            <span className="size-1.5 rounded-full" style={{ background: colorOf(b.id) }} aria-hidden />
            {shortName(b.name)}
          </button>
        );
      })}
    </div>
  );
}

/** "AI Center" → "AC", "The Tower" → "TO": two letters that tell buildings apart in the narrow rail. */
function shortName(name: string) {
  const words = name.split(/\s+/).filter((w) => w && !/^(the|a|an)$/i.test(w));
  const letters = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? name).slice(0, 2);
  return letters.slice(0, 2).toUpperCase();
}

/** Deliveries sent by staff that wait for a manager, shown next to "Deliveries". */
function WaitingCount({ dot }: { dot?: boolean }) {
  const { building } = useBuilding();
  // The building id in the key keeps each building's count apart; the API ignores it.
  const { data, mutate } = useSWR<{ total: number }>(`/stock-entries?status=WAITING&pageSize=1&b=${building.id}`, { refreshInterval: 60_000 });
  useEffect(() => {
    const refresh = () => void mutate();
    window.addEventListener(ENTRIES_CHANGED, refresh);
    return () => window.removeEventListener(ENTRIES_CHANGED, refresh);
  }, [mutate]);
  if (!data?.total) return null;
  if (dot) {
    return (
      <span className="absolute right-1 top-1 min-w-4 rounded-full bg-amber-500 px-1 text-center text-[10px] font-semibold leading-4 text-white tabular-nums" aria-label={`${data.total} waiting for approval`}>
        {data.total}
      </span>
    );
  }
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
