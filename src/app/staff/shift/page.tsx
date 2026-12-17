"use client";

import { useCallback, useEffect, useState } from "react";
import { StaffShell } from "@/components/staff/StaffShell";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

export default function StaffShiftPage() {
  const { ready, authFetch } = useStaffAuth();
  const [stats, setStats] = useState<{ ordersHandled: number; vouchersRedeemed: number; avgAckSeconds: number | null }>({
    ordersHandled: 0,
    vouchersRedeemed: 0,
    avgAckSeconds: null,
  });
  const [notes, setNotes] = useState<Array<{ id: string; staff_name: string; note: string; created_at: string }>>([]);
  const [note, setNote] = useState("");
  const [managerMsg, setManagerMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch("/api/staff/shift");
    if (res.ok) {
      const d = await res.json();
      if (d.stats) setStats(d.stats);
      setNotes(d.notes ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    await authFetch("/api/staff/shift", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: note.trim() }),
    });
    setNote("");
    void load();
  }

  async function callManager() {
    const reason = prompt("Reason for calling manager (required):");
    if (!reason?.trim()) return;
    const res = await authFetch("/api/staff/alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "call_manager", reason: reason.trim() }),
    });
    if (res.ok) setManagerMsg("Manager alerted.");
  }

  if (!ready) return null;

  return (
    <StaffShell title="My Shift">
      <div className="mb-4 grid grid-cols-3 gap-2">
        <div className="rounded-xl border bg-card p-3 text-center shadow-sm">
          <div className="text-xs text-muted-foreground">Orders</div>
          <div className="text-xl font-bold">{stats.ordersHandled}</div>
        </div>
        <div className="rounded-xl border bg-card p-3 text-center shadow-sm">
          <div className="text-xs text-muted-foreground">Vouchers</div>
          <div className="text-xl font-bold">{stats.vouchersRedeemed}</div>
        </div>
        <div className="rounded-xl border bg-card p-3 text-center shadow-sm">
          <div className="text-xs text-muted-foreground">Avg Ack</div>
          <div className="text-xl font-bold">{stats.avgAckSeconds !== null ? `${stats.avgAckSeconds}s` : "—"}</div>
        </div>
      </div>

      <Button variant="destructive" className="mb-4 w-full" onClick={callManager}>
        Call Manager
      </Button>
      {managerMsg ? <p className="mb-3 text-sm font-medium text-primary">{managerMsg}</p> : null}

      <form onSubmit={addNote} className="mb-4 flex flex-col gap-2 rounded-2xl border bg-card p-4 shadow-sm">
        <label className="text-xs font-semibold">Handover Note for Next Shift</label>
        <textarea
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="VIP table, low stock, or equipment note…"
          className="rounded-lg border bg-background p-2.5 text-sm"
        />
        <Button type="submit">Save Note</Button>
      </form>

      <div className="space-y-2">
        {notes.map((n) => (
          <div key={n.id} className="rounded-xl border bg-card p-3 text-sm">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">{n.staff_name}</span>
              <span>{new Date(n.created_at).toLocaleTimeString()}</span>
            </div>
            <p className="mt-1">{n.note}</p>
          </div>
        ))}
      </div>
    </StaffShell>
  );
}
