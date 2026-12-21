/**
 * Path the app is served under, e.g. "/stock" (empty when it has a domain of its own).
 * Next adds it to <Link>, the router and its own assets. Plain links, fetch and
 * window.location need withBase().
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const withBase = (path: string) => `${BASE_PATH}${path}`;

/** Path inside the app, as usePathname() reports it. */
export function currentPath() {
  const { pathname } = window.location;
  const inside = BASE_PATH && (pathname === BASE_PATH || pathname.startsWith(`${BASE_PATH}/`));
  return (inside ? pathname.slice(BASE_PATH.length) : pathname) || "/";
}
