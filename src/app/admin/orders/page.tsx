"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface OrderRow {
  id: string;
  number: number;
  status: string;
  subtotal: number;
  needs_attention: boolean;
  submitted_at: string;
  tables?: { number?: string } | null;
  order_items?: Array<{ name_snapshot: string; quantity: number }>;
}

const STATUSES = ["all", "received", "acknowledged", "preparing", "served", "delivered", "cancelled"];

export default function AdminOrdersPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [filter, setFilter] = useState("all");

  const load = useCallback(async () => {
    const res = await authFetch(`/api/admin/orders?status=${encodeURIComponent(filter)}`);
    if (res.ok) {
      const d = await res.json();
      setOrders(d.orders ?? []);
    }
  }, [authFetch, filter]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function overrideStatus(id: string, status: string) {
    const reason = prompt(`Reason for setting status to ${status}:`) ?? "";
    if (!reason.trim()) return;
    await authFetch("/api/admin/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, reason: reason.trim() }),
    });
    void load();
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <AdminHeader title="Orders Management" onLogout={logout} />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setFilter(s)}
            className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${filter === s ? "border-primary bg-primary text-primary-foreground" : "bg-card"}`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {orders.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4 shadow-sm">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold">#{o.number} · Table {o.tables?.number ?? "?"}</span>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold uppercase">{o.status}</span>
                {o.needs_attention ? <span className="text-xs font-bold text-destructive">Escalated</span> : null}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {(o.order_items ?? []).map((i) => `${i.quantity}× ${i.name_snapshot}`).join(", ")}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {(o.subtotal / 100).toFixed(2)} · {new Date(o.submitted_at).toLocaleString()}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => overrideStatus(o.id, "acknowledged")}>Ack</Button>
              <Button size="sm" variant="outline" onClick={() => overrideStatus(o.id, "delivered")}>Delivered</Button>
              <Button size="sm" variant="destructive" onClick={() => overrideStatus(o.id, "cancelled")}>Void/Cancel</Button>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
