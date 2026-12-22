import { currentPath, withBase } from "./base";
import { storedBuildingId } from "./building";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Options = {
  method?: string;
  body?: unknown;
  form?: FormData;
};

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const building = storedBuildingId();
  if (building) headers["X-Building"] = building;
  const init: RequestInit = { method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"), credentials: "include", headers };
  if (opts.form) init.body = opts.form;
  else if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(withBase(`/api${path}`), init);
  if (res.status === 401 && !path.startsWith("/auth/")) {
    if (typeof window !== "undefined" && currentPath() !== "/login") {
      // Session expired: full reload to the login page.
      window.location.href = withBase(`/login?next=${encodeURIComponent(currentPath())}`);
    }
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export const fetcher = <T,>(path: string) => api<T>(path);

/** For plain links (downloads, images) that can't send the header: add ?building=. */
export function withBuilding(url: string) {
  const id = storedBuildingId();
  if (!id) return url;
  return `${url}${url.includes("?") ? "&" : "?"}building=${encodeURIComponent(id)}`;
}

/** Build a query string, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
}

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Something went wrong";
}

/**
 * Deliveries changed (approved, sent, deleted). The sidebar's "waiting" badge keeps its own
 * cache outside the page's building cache, so it listens for this instead of a cache mutate.
 */
export const ENTRIES_CHANGED = "stock:entries-changed";
export const notifyEntriesChanged = () => window.dispatchEvent(new Event(ENTRIES_CHANGED));
