"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export interface BoardOrder {
  id: string;
  number: number;
  status: string;
  has_allergy: boolean;
  needs_attention: boolean;
  flagged_issue?: string | null;
  assigned_to?: string | null;
  submitted_at: string;
  notes?: string | null;
  subtotal: number;
  tables?: { number?: string } | null;
  order_items?: Array<{ name_snapshot: string; quantity: number; notes?: string | null }>;
}

function formatElapsed(submittedAt: string, nowMs: number): { label: string; sec: number } {
  const sec = Math.max(0, Math.floor((nowMs - new Date(submittedAt).getTime()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return { label: `${m}:${String(s).padStart(2, "0")}`, sec };
}

export function OrderCard({
  order,
  nowMs,
  onStatus,
}: {
  order: BoardOrder;
  nowMs: number;
  onStatus: (id: string, status: string) => void;
}) {
  const table = order.tables?.number ?? "?";
  const elapsed = formatElapsed(order.submitted_at, nowMs);
  const isReceived = order.status === "received" || order.status === "new";
  const isEscalated = order.needs_attention || (isReceived && elapsed.sec >= 90);
  const itemCount = (order.order_items ?? []).reduce((n, i) => n + i.quantity, 0);

  return (
    <div className={`rounded-2xl border bg-card p-4 shadow-sm ${isEscalated ? "border-destructive ring-2 ring-destructive" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <Link href={`/staff/orders/${order.id}`} className="text-lg font-bold hover:text-primary">
          #{order.number} · Table {table}
        </Link>
        <div className="flex items-center gap-2">
          <span className={`ltr-num rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${isEscalated ? "bg-destructive text-destructive-foreground" : "bg-muted"}`}>
            {elapsed.label}
          </span>
          <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold uppercase text-primary">
            {order.status}
          </span>
        </div>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{itemCount} items</span>
        {order.has_allergy ? (
          <span className="rounded bg-destructive px-2 py-0.5 font-bold text-destructive-foreground">⚠ ALLERGY</span>
        ) : null}
        {isEscalated ? (
          <span className="font-bold text-destructive">Needs immediate attention</span>
        ) : null}
      </div>

      <ul className="mt-2.5 space-y-1 text-sm">
        {(order.order_items ?? []).map((it, i) => (
          <li key={i}>
            <span className="font-semibold">{it.quantity}×</span> {it.name_snapshot}
            {it.notes ? <span className="text-muted-foreground"> — {it.notes}</span> : null}
          </li>
        ))}
      </ul>

      {order.notes ? <p className="mt-2 rounded bg-muted/50 px-2.5 py-1.5 text-xs">Notes: {order.notes}</p> : null}
      {order.flagged_issue ? <p className="mt-1 text-xs font-semibold text-destructive">Issue: {order.flagged_issue}</p> : null}

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {isReceived ? (
          <Button onClick={() => onStatus(order.id, "acknowledged")}>Ack</Button>
        ) : (
          <Button variant="outline" onClick={() => onStatus(order.id, "acknowledged")}>Ack</Button>
        )}
        <Button variant={order.status === "acknowledged" ? "default" : "outline"} onClick={() => onStatus(order.id, "preparing")}>
          Preparing
        </Button>
        <Button variant={order.status === "preparing" ? "default" : "outline"} onClick={() => onStatus(order.id, "served")}>
          Served
        </Button>
        <Button variant={order.status === "served" ? "default" : "outline"} onClick={() => onStatus(order.id, "delivered")}>
          Delivered
        </Button>
      </div>
    </div>
  );
}
