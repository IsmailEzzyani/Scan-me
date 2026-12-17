"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { STAFF_ROLES } from "@/lib/staff/permissions";
import { Button } from "@/components/ui/button";

interface StaffMember {
  id: string;
  name: string;
  role: string;
  active: boolean;
  created_at: string;
}

export default function AdminStaffPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [members, setMembers] = useState<StaffMember[]>([]);
  const [name, setName] = useState("");
  const [role, setRole] = useState<string>("waiter");
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch("/api/admin/staff");
    if (res.ok) {
      const d = await res.json();
      setMembers(d.staff ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await authFetch("/api/admin/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), role, pin }),
    });
    if (!res.ok) {
      setMsg("Failed to add staff member.");
      return;
    }
    setName("");
    setPin("");
    setMsg("Staff member added.");
    void load();
  }

  async function resetPin(id: string) {
    const nextPin = prompt("Enter new PIN (4-12 digits):");
    if (!nextPin || nextPin.length < 4) return;
    await authFetch("/api/admin/staff", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, pin: nextPin }),
    });
    setMsg("PIN reset.");
  }

  async function toggleActive(m: StaffMember) {
    await authFetch("/api/admin/staff", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: m.id, active: !m.active }),
    });
    void load();
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Staff & Roles" onLogout={logout} />

      <form onSubmit={addStaff} className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-sm">
        <label className="min-w-[160px] flex-1 text-xs font-medium">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} required className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </label>
        <label className="min-w-[140px] text-xs font-medium">
          Role
          <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm">
            {STAFF_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label className="min-w-[120px] text-xs font-medium">
          PIN (4+ digits)
          <input value={pin} onChange={(e) => setPin(e.target.value)} minLength={4} required className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </label>
        <Button type="submit">Add Staff</Button>
        {msg ? <span className="w-full text-xs font-medium text-primary">{msg}</span> : null}
      </form>

      <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-3 font-semibold">{m.name}</td>
                <td className="px-4 py-3"><span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold uppercase">{m.role}</span></td>
                <td className="px-4 py-3 text-xs">{m.active ? "Active" : "Inactive"}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="outline" onClick={() => resetPin(m.id)}>Reset PIN</Button>
                    <Button size="sm" variant={m.active ? "destructive" : "default"} onClick={() => toggleActive(m)}>
                      {m.active ? "Deactivate" : "Activate"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
