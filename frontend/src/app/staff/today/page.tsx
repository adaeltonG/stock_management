"use client";

import { useState } from "react";
import useSWR from "swr";
import { History } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { isoDate, num, qty, units as unitsText } from "@/lib/format";
import type { Movement } from "@/lib/types";
import { Empty, Loading } from "@/components/ui";
import { ItemPhoto } from "@/components/ItemPhoto";

const time = (v: string) => new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

export default function StaffTodayPage() {
  const { user } = useAuth();
  const [today] = useState(() => isoDate(new Date()));
  const { data } = useSWR<{ movements: Movement[]; total: number }>(`/movements?type=OUT&mine=true&from=${today}&pageSize=500`);
  const movements = data?.movements ?? [];
  const units = movements.reduce((s, m) => s - num(m.quantity), 0);

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Taken out today</h1>
      <p className="mt-1 text-sm text-gray-500">
        {data ? `${movements.length} item${movements.length === 1 ? "" : "s"}, ${qty(units)} unit${units === 1 ? "" : "s"}` : " "} by {user?.name}
      </p>

      {!data ? (
        <Loading />
      ) : movements.length === 0 ? (
        <Empty icon={<History className="size-12" />} title="Nothing taken out yet today" />
      ) : (
        <ul className="mt-4 divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
          {movements.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3">
              {m.item && <ItemPhoto item={m.item} className="size-12 shrink-0 rounded-md" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{m.item?.name}</span>
                <span className="block truncate text-sm text-gray-500">
                  {time(m.createdAt)} · {[m.reason, m.reference].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-gray-900">
                {unitsText(-num(m.quantity), m.item?.unit ?? "")}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-sm text-gray-500">Made a mistake? Tell your manager, who can correct the stock.</p>
    </>
  );
}
