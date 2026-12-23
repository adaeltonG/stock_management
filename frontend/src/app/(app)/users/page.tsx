"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { LogOut, Plus, UserCog } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { dateTime } from "@/lib/format";
import type { Role, User } from "@/lib/types";
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Table } from "@/components/ui";
import { RequireRole } from "@/components/Shell";
import { useBuilding } from "@/lib/building";
import { useToast } from "@/components/toast";
import { useDialog } from "@/components/dialog";

const ROLE_INFO: Record<Role, string> = {
  ADMIN: "Everything, including managing users",
  MANAGER: "Items, deliveries, stock takes, reports and settings",
  STAFF: "Take stock out, count during stock takes, view items",
};

export default function UsersPage() {
  const { user: me } = useAuth();
  const { data, mutate } = useSWR<{ users: User[] }>("/users");
  const [editing, setEditing] = useState<User | null | "new">(null);

  return (
    <RequireRole min="ADMIN">
      <PageHeader
        title="Users"
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Add user
          </Button>
        }
      />
      <Card>
        {!data ? (
          <Loading />
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th className="hidden sm:table-cell">Building</th>
                <th className="hidden md:table-cell">Last sign in</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className={u.active ? "" : "opacity-60"}>
                  <td>
                    <div className="font-medium">
                      {u.name} {u.id === me?.id && <span className="text-xs text-gray-400">(you)</span>}
                    </div>
                    <div className="text-xs text-gray-500">{u.email}</div>
                  </td>
                  <td>
                    <Badge color={u.role === "ADMIN" ? "green" : u.role === "MANAGER" ? "blue" : "gray"}>{u.role.toLowerCase()}</Badge>
                  </td>
                  <td className="hidden text-gray-600 sm:table-cell">{u.building?.name ?? "All buildings"}</td>
                  <td className="hidden text-gray-600 md:table-cell">{u.lastLoginAt ? dateTime(u.lastLoginAt) : "Never"}</td>
                  <td>{u.active ? <Badge color="green">Active</Badge> : <Badge>Disabled</Badge>}</td>
                  <td className="text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(u)}>
                      <UserCog className="size-4" /> Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <UserModal
        key={editing === "new" ? "new" : editing?.id ?? "none"}
        user={editing === "new" ? null : editing}
        open={editing !== null}
        isSelf={editing !== "new" && editing?.id === me?.id}
        onClose={() => setEditing(null)}
        onSaved={() => mutate()}
      />
    </RequireRole>
  );
}

function UserModal({ user, open, isSelf, onClose, onSaved }: { user: User | null; open: boolean; isSelf: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "STAFF");
  const [active, setActive] = useState(user?.active ?? true);
  const [buildingId, setBuildingId] = useState(user?.buildingId ?? "");
  const { buildings } = useBuilding();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const dialog = useDialog();

  async function signOutEverywhere() {
    if (!user) return;
    if (!(await dialog.confirm({ title: `Sign ${user.name} out everywhere?`, message: "They'll need their password to sign in again on every device.", confirmLabel: "Sign out" }))) return;
    try {
      const { count } = await api<{ count: number }>(`/users/${user.id}/sign-out`, { method: "POST" });
      toast(`${user.name} signed out of ${count} device${count === 1 ? "" : "s"}`);
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (user) {
        await api(`/users/${user.id}`, { method: "PATCH", body: { name, email, role, active, buildingId, ...(password ? { password } : {}) } });
        toast("User updated");
      } else {
        await api("/users", { body: { name, email, role, buildingId, password } });
        toast("User added");
      }
      onSaved();
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={user ? `Edit ${user.name}` : "Add user"}
      footer={
        <>
          {user && !isSelf && (
            <Button variant="ghost" className="mr-auto" onClick={signOutEverywhere}>
              <LogOut className="size-4" /> Sign out everywhere
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" loading={busy}>
            Save
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="grid gap-4 short:gap-3 sm:grid-cols-2">
        <Field label="Full name">
          <Input required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Sign-in email or username">
          <Input autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Role" hint={ROLE_INFO[role]} className="sm:col-span-2">
          <Select value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="STAFF">Staff</option>
            <option value="MANAGER">Manager</option>
            <option value="ADMIN">Admin</option>
          </Select>
        </Field>
        <Field label="Building">
          <Select value={buildingId} disabled={isSelf} onChange={(e) => setBuildingId(e.target.value)}>
            <option value="">All buildings</option>
            {buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={user ? "New password" : "Password"}>
          <Input
            type="password"
            autoComplete="new-password"
            required={!user}
            minLength={8}
            placeholder={user ? "Leave blank to keep" : "At least 8 characters"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {user && !isSelf && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="size-5 accent-brand-700" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Account active (untick to block sign in)
          </label>
        )}
      </form>
    </Modal>
  );
}
