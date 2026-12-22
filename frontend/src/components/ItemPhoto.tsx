"use client";

import { useState } from "react";
import clsx from "clsx";
import { withBase } from "@/lib/base";

type PhotoItem = { id: string; name: string; image?: string | null };

/** An item's photo, whole (never cropped) on a white tile, or its initials on a plain tile when it has none (or it fails to load). */
export function ItemPhoto({ item, className }: { item: PhotoItem; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (item.image && failed !== item.image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={withBase(`/api/items/${item.id}/image?v=${item.image}`)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(item.image ?? null)}
        className={clsx("bg-white object-contain outline-1 -outline-offset-1 outline-black/5", className)}
      />
    );
  }
  const initials = item.name
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <div className={clsx("@container flex items-center justify-center bg-gray-100 font-semibold text-gray-400", className)} aria-hidden>
      <span className="text-[26cqw] leading-none tracking-tight">{initials || "?"}</span>
    </div>
  );
}
