"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { ClipboardCheck, Plus } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { date, dateTime } from "@/lib/format";
import type { Category, StockTake } from "@/lib/types";
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select } from "@/components/ui";
import { useToast } from "@/components/toast";

export default function StockTakesPage() {
  const { can } = useAuth();
  const { data } = useSWR<{ stockTakes: StockTake[] }>("/stock-takes");
  const [starting, setStarting] = useState(false);

  const open = data?.stockTakes.filter((t) => t.status === "IN_PROGRESS") ?? [];
  const closed = data?.stockTakes.filter((t) => t.status !== "IN_PROGRESS") ?? [];

  return (
    <>
      <PageHeader
        title="Stock take"
        subtitle="Count what's on the shelves and correct the system."
        actions={
          can("MANAGER") && (
            <Button size="lg" onClick={() => setStarting(true)}>
              <Plus className="size-5" /> Start stock take
            </Button>
          )
        }
      />
      {!data ? (
        <Loading />
      ) : (
        <>
          {open.length === 0 ? (
            <Card className="mb-8">
              <Empty icon={<ClipboardCheck className="size-12" />} title="No stock take in progress">
                {can("MANAGER") ? "Start one to begin counting." : "Ask a manager to start one."}
              </Empty>
            </Card>
          ) : (
            <div className="mb-8 grid gap-4 md:grid-cols-2">
              {open.map((t) => {
                const total = t._count?.lines ?? 0;
                const pct = total ? Math.round(((t.countedLines ?? 0) / total) * 100) : 0;
                return (
                  <Link key={t.id} href={`/stock-take/${t.id}`}>
                    <Card className="p-5 transition hover:border-brand-400 hover:shadow-md">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold">{t.name}</h2>
                        <Badge color="blue">In progress</Badge>
                      </div>
                      <p className="mt-1 text-sm text-gray-500">
                        Started {dateTime(t.createdAt)} by {t.startedBy?.name ?? "—"}
                      </p>
                      <div className="mt-4 h-3 overflow-hidden rounded-full bg-gray-100">
                        <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-2 text-sm font-medium text-gray-700">
                        {t.countedLines} of {total} items counted ({pct}%)
                      </p>
                      <p className="mt-4 text-center font-semibold text-brand-700">Tap to continue counting →</p>
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}

          {closed.length > 0 && (
            <>
              <h2 className="mb-3 font-semibold text-gray-700">History</h2>
              <Card>
                <ul className="divide-y divide-gray-100">
                  {closed.map((t) => (
                    <li key={t.id}>
                      <Link href={`/stock-take/${t.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50">
                        <span>
                          <span className="font-medium">{t.name}</span>
                          <span className="block text-sm text-gray-500">
                            {date(t.createdAt)} · {t.countedLines}/{t._count?.lines} counted
                          </span>
                        </span>
                        {t.status === "COMPLETED" ? <Badge color="green">Completed</Badge> : <Badge>Cancelled</Badge>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </>
          )}
        </>
      )}
      <StartModal open={starting} onClose={() => setStarting(false)} />
    </>
  );
}

function StartModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { data: cats } = useSWR<{ categories: Category[] }>(open ? "/categories" : null);
  const [name, setName] = useState(() => `Stock take ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`);
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { stockTake } = await api<{ stockTake: StockTake }>("/stock-takes", { body: { name, categoryId: categoryId || null } });
      router.push(`/stock-take/${stockTake.id}`);
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start a stock take"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="start-take" loading={busy}>
            Start counting
          </Button>
        </>
      }
    >
      <form id="start-take" onSubmit={submit} className="space-y-4">
        <Field label="Name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="What to count" hint="Stock keeps moving while you count; corrections are worked out when you finish.">
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All items</option>
            {cats?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                Only {c.name}
              </option>
            ))}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}
