"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { OrderCard, type BoardOrder } from "@/components/staff/OrderCard";

type Filter = "all" | "new" | "acknowledged" | "preparing" | "served" | "cancelled";

export default function Board() {
  const router = useRouter();
  const [orders, setOrders] = useState<BoardOrder[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const seen = useRef<Set<string>>(new Set());

  const token = () => (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_staff") ?? "" : "");

  const beep = useCallback(() => {
    try {
      const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.1;
      o.start(); o.stop(ctx.currentTime + 0.2);
    } catch { /* */ }
  }, []);

  const load = useCallback(async () => {
    const res = await fetch("/api/staff/orders", { headers: { Authorization: `Bearer ${token()}` } });
    if (res.status === 401) { router.push("/staff/login"); return; }
    const data = await res.json();
    const list: BoardOrder[] = data.orders ?? [];
    // new-order sound alert
    for (const o of list) { if (!seen.current.has(o.id) && seen.current.size > 0) beep(); seen.current.add(o.id); }
    setOrders(list);
  }, [router, beep]);

  // Supabase Realtime is the production path; we poll as a reliable backup. (spec section 10)
  useEffect(() => { void load(); const iv = setInterval(load, 2500); return () => clearInterval(iv); }, [load]);

  async function onStatus(id: string, status: string) {
    await fetch(`/api/staff/orders/${id}/status`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` }, body: JSON.stringify({ status }) });
    void load();
  }

  const visible = orders.filter((o) => filter === "all" || o.status === filter);

  return (
    <main className="mx-auto max-w-2xl px-3 py-4">
      <div className="mb-3 flex items-center justify-between"><h1 className="text-xl font-bold">Orders</h1><a href="/staff/redeem" className="rounded-md border px-3 py-2 text-sm">Redeem</a></div>
      <div className="mb-3 flex flex-wrap gap-1">
        {(["all", "new", "acknowledged", "preparing", "served", "cancelled"] as Filter[]).map((f) => <button key={f} onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1 text-sm ${filter === f ? "bg-primary text-primary-foreground" : ""}`}>{f}</button>)}
      </div>
      {visible.length === 0 ? <p className="py-12 text-center text-muted-foreground">No orders.</p> : <div className="flex flex-col gap-3">{visible.map((o) => <OrderCard key={o.id} order={o} onStatus={onStatus} />)}</div>}
    </main>
  );
}
