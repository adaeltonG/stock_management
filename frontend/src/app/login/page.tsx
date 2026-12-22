"use client";

import { useState, type FormEvent } from "react";
import { api, errorMessage } from "@/lib/api";
import { withBase } from "@/lib/base";
import type { User } from "@/lib/types";
import { Button, Field, Input } from "@/components/ui";
import { Mark } from "@/components/Mark";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await api<{ user: User }>("/auth/login", { body: { email, password } });
      const next = new URLSearchParams(window.location.search).get("next");
      // Only allow same-site relative redirects.
      // Staff go to the employee app unless they were heading somewhere else.
      const fallback = user.role === "STAFF" ? "/staff" : "/";
      window.location.href = withBase(next && next.startsWith("/") && !next.startsWith("//") ? next : fallback);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center gap-2.5">
          <Mark className="size-7" />
          <span className="text-[17px] font-semibold tracking-[-0.02em]">
            Stock <span className="font-normal text-gray-500">Manager</span>
          </span>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Sign in</h1>
          <p className="mt-1.5 text-sm text-gray-500">Use the login and password your administrator gave you.</p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Email or username">
              <Input autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            </Field>
            <Field label="Password">
              <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-inset ring-red-200">{error}</p>}
            <Button type="submit" size="lg" loading={busy} className="w-full">
              Sign in
            </Button>
          </form>
        </div>

        <p className="text-xs text-gray-400">Forgot your password? Ask an administrator to reset it.</p>
      </div>

      {/* Decorative panel: rows of "shelves" in the mark's style */}
      <div className="relative hidden overflow-hidden bg-brand-900 lg:block" aria-hidden>
        <div className="absolute inset-0 flex flex-col justify-center gap-5 px-16 opacity-90">
          {SHELVES.map((row, r) => (
            <div key={r} className="flex gap-2.5 border-b border-white/10 pb-5">
              {row.map((w, c) => (
                <span
                  key={c}
                  className="h-9 rounded-[3px]"
                  style={{ width: `${w}%`, background: c % 3 === 0 ? "var(--color-brand-500)" : c % 3 === 1 ? "var(--color-brand-700)" : "var(--color-brand-800)" }}
                />
              ))}
            </div>
          ))}
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-brand-950 to-transparent px-16 pb-14 pt-32">
          <p className="max-w-md text-[26px] font-semibold leading-snug tracking-[-0.02em] text-white">Every item counted, every delivery logged.</p>
        </div>
      </div>
    </div>
  );
}

// Box widths per shelf (percent of the row).
const SHELVES = [
  [14, 9, 22, 11, 8, 17],
  [20, 12, 9, 15, 24],
  [8, 16, 11, 26, 10, 9],
  [18, 10, 21, 13, 14],
  [11, 24, 9, 12, 18, 8],
  [15, 9, 19, 22, 11],
];
