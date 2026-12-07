"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";

interface AuditRow {
  id: string;
  actor: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  diff: Record<string, unknown>;
  created_at: string;
}

export default function AdminAuditPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/audit");
      if (res.ok) {
        const d = await res.json();
        setRows(d.audit ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Audit Log" onLogout={logout} />
      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading audit log…</p>
      ) : rows.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No audit events recorded yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-muted/40 uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{new Date(r.created_at).toLocaleString()}</td>
                  <td className="px-4 py-3 font-mono font-semibold">{r.action}</td>
                  <td className="px-4 py-3 font-mono">{r.entity}</td>
                  <td className="px-4 py-3 font-mono text-muted-foreground">{r.actor ?? "system"}</td>
                  <td className="max-w-xs truncate px-4 py-3 font-mono text-muted-foreground">{JSON.stringify(r.diff)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
