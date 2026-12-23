"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Laptop, Smartphone, Tablet } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { Badge, Button, Card, Field, Input, Loading, PageHeader } from "@/components/ui";
import { useToast } from "@/components/toast";
import { useDialog } from "@/components/dialog";

type Device = { id: string; createdAt: string; lastSeenAt: string; ip: string | null; userAgent: string | null; current: boolean };

/** "Chrome on Windows" from a browser's user agent. */
function describe(ua: string | null) {
  if (!ua) return { name: "Unknown device", kind: "laptop" as const };
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const kind = os === "iPad" ? ("tablet" as const) : os === "iPhone" || os === "Android" ? ("phone" as const) : ("laptop" as const);
  return { name: os ? `${browser} on ${os}` : browser, kind };
}

export default function AccountPage() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useDialog();
  const { data: devices, mutate: mutateDevices } = useSWR<{ sessions: Device[] }>("/auth/sessions");
  const others = devices?.sessions.filter((d) => !d.current).length ?? 0;

  async function signOutOthers() {
    if (!(await dialog.confirm({ title: "Sign out of all other devices?", message: "You stay signed in here. Everywhere else will need your password again.", confirmLabel: "Sign out others" }))) return;
    try {
      const { count } = await api<{ count: number }>("/auth/logout-others", { method: "POST" });
      toast(`Signed out of ${count} other device${count === 1 ? "" : "s"}`);
      void mutateDevices();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function signOutOne(id: string) {
    try {
      await api(`/auth/sessions/${id}`, { method: "DELETE" });
      toast("Device signed out");
      void mutateDevices();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      toast("The new passwords don't match", "error");
      return;
    }
    setBusy(true);
    try {
      await api("/auth/change-password", { body: { currentPassword: current, newPassword: next } });
      toast("Password changed. Your other devices have been signed out.");
      void mutateDevices();
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="My account" />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
      <Card className="p-6">
        <h2 className="mb-4 font-semibold">Change password</h2>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Current password">
            <Input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="New password" hint="At least 8 characters">
            <Input type="password" autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Confirm new password">
            <Input type="password" autoComplete="new-password" minLength={8} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy}>
            Change password
          </Button>
        </form>
      </Card>

      <Card className="p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Signed-in devices</h2>
          {others > 0 && (
            <Button variant="outline" size="sm" onClick={signOutOthers}>
              Sign out of all other devices
            </Button>
          )}
        </div>
        {!devices ? (
          <Loading />
        ) : (
          <ul className="divide-y divide-gray-100">
            {devices.sessions.map((d) => {
              const { name, kind } = describe(d.userAgent);
              const Icon = kind === "phone" ? Smartphone : kind === "tablet" ? Tablet : Laptop;
              return (
                <li key={d.id} className="flex items-center gap-3 py-3">
                  <Icon className="size-5 shrink-0 text-gray-400" strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
                      {name}
                      {d.current && <Badge color="green">This device</Badge>}
                    </p>
                    <p className="text-xs text-gray-500">
                      Signed in {dateTime(d.createdAt)}, last active {dateTime(d.lastSeenAt)}
                      {d.ip ? `, from ${d.ip}` : ""}
                    </p>
                  </div>
                  {!d.current && (
                    <Button variant="ghost" size="sm" onClick={() => signOutOne(d.id)}>
                      Sign out
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      </div>
    </>
  );
}
