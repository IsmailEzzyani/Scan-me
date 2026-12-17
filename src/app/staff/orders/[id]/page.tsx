"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { StaffShell } from "@/components/staff/StaffShell";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface OrderDetail {
  id: string;
  number: number;
  status: string;
  subtotal: number;
  notes: string | null;
  has_allergy: boolean;
  needs_attention: boolean;
  flagged_issue: string | null;
  submitted_at: string;
  acknowledged_at: string | null;
  tables?: { number?: string } | null;
  order_items?: Array<{ id: string; name_snapshot: string; unit_price_snapshot: number; quantity: number; notes?: string | null }>;
}

const TIMELINE = ["received", "acknowledged", "preparing", "served", "delivered"];

export default function StaffOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { ready, authFetch } = useStaffAuth();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch(`/api/staff/orders/${id}`);
    if (res.ok) {
      const d = await res.json();
      setOrder(d.order ?? null);
    }
  }, [authFetch, id]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function changeStatus(status: string) {
    setMsg(null);
    const res = await authFetch(`/api/staff/orders/${id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setMsg(d.error === "transition_not_allowed" ? "Not allowed for your role/stage (ask manager)." : "Failed.");
      return;
    }
    void load();
  }

  async function flagIssue() {
    const reason = prompt("Describe the issue for the manager:");
    if (!reason?.trim()) return;
    const res = await authFetch("/api/staff/alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "flag_issue", reason: reason.trim(), orderId: id }),
    });
    if (res.ok) {
      setMsg("Manager notified.");
      void load();
    }
  }

  if (!ready) return null;

  return (
    <StaffShell>
      <div className="mb-3 flex items-center justify-between">
        <Link href="/staff/board" className="text-sm font-medium text-primary hover:underline">
          ← Back to Board
        </Link>
      </div>

      {!order ? (
        <p className="py-12 text-center text-muted-foreground">Loading order…</p>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h1 className="text-xl font-bold">Order #{order.number} · Table {order.tables?.number ?? "?"}</h1>
              <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold uppercase text-primary">{order.status}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Submitted {new Date(order.submitted_at).toLocaleTimeString()}</p>

            <div className="mt-4 flex items-center justify-between gap-1 text-[11px]">
              {TIMELINE.map((step, i) => {
                const curIdx = TIMELINE.indexOf(order.status === "new" ? "received" : order.status);
                const done = order.status !== "cancelled" && i <= curIdx;
                return (
                  <div key={step} className={`flex-1 rounded-md py-1.5 text-center font-medium capitalize ${done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                    {step}
                  </div>
                );
              })}
            </div>

            <ul className="mt-4 divide-y text-sm">
              {(order.order_items ?? []).map((it) => (
                <li key={it.id} className="flex justify-between py-2">
                  <div>
                    <span className="font-semibold">{it.quantity}×</span> {it.name_snapshot}
                    {it.notes ? <div className="text-xs text-muted-foreground">{it.notes}</div> : null}
                  </div>
                  <span className="font-mono text-xs">{((it.unit_price_snapshot * it.quantity) / 100).toFixed(2)}</span>
                </li>
              ))}
            </ul>

            {order.notes ? <p className="mt-2 rounded bg-muted/50 p-2 text-xs">Order notes: {order.notes}</p> : null}
            {order.flagged_issue ? <p className="mt-2 text-xs font-semibold text-destructive">Flagged: {order.flagged_issue}</p> : null}
          </div>

          {msg ? <p role="alert" className="rounded-lg border bg-card p-3 text-sm font-medium">{msg}</p> : null}

          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => changeStatus("acknowledged")}>Acknowledge</Button>
            <Button variant="outline" onClick={() => changeStatus("preparing")}>Preparing</Button>
            <Button variant="outline" onClick={() => changeStatus("served")}>Served</Button>
            <Button variant="outline" onClick={() => changeStatus("delivered")}>Delivered</Button>
            <Button variant="secondary" onClick={flagIssue}>Flag Issue</Button>
            <Button variant="destructive" onClick={() => changeStatus("cancelled")}>Cancel Order</Button>
          </div>
        </div>
      )}
    </StaffShell>
  );
}
