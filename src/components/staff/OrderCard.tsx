"use client";

import { Button } from "@/components/ui/button";

export interface BoardOrder {
  id: string; number: number; status: string; has_allergy: boolean; needs_attention: boolean; notes?: string | null; subtotal: number;
  tables?: { number?: string } | null; order_items?: Array<{ name_snapshot: string; quantity: number; notes?: string | null }>;
}

export function OrderCard({ order, onStatus }: { order: BoardOrder; onStatus: (id: string, status: string) => void }) {
  const table = order.tables?.number ?? "?";
  return (
    <div className={`rounded-lg border p-3 ${order.needs_attention ? "border-destructive ring-2 ring-destructive" : ""}`}>
      <div className="flex items-center justify-between">
        <span className="text-lg font-bold">#{order.number} · Table {table}</span>
        <span className="rounded-full bg-muted px-2 py-1 text-xs">{order.status}</span>
      </div>
      {order.has_allergy ? <div className="mt-1 inline-block rounded bg-destructive px-2 py-1 text-xs font-bold text-destructive-foreground">⚠ ALLERGY</div> : null}
      <ul className="mt-2 text-sm">
        {(order.order_items ?? []).map((it, i) => <li key={i}>{it.quantity}× {it.name_snapshot}{it.notes ? ` — ${it.notes}` : ""}</li>)}
      </ul>
      {order.notes ? <p className="mt-1 text-xs text-muted-foreground">Notes: {order.notes}</p> : null}
      {order.needs_attention ? <p className="mt-1 text-xs font-bold text-destructive">Needs attention</p> : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {order.status === "new" ? <Button onClick={() => onStatus(order.id, "acknowledged")}>Acknowledge</Button> : <Button variant="outline" onClick={() => onStatus(order.id, "acknowledged")}>Ack</Button>}
        <Button variant="outline" onClick={() => onStatus(order.id, "preparing")}>Preparing</Button>
        <Button variant="outline" onClick={() => onStatus(order.id, "served")}>Served</Button>
        <Button variant="ghost" onClick={() => onStatus(order.id, "cancelled")}>Cancel</Button>
      </div>
    </div>
  );
}
