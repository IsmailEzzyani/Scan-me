"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { OrderCard, type BoardOrder } from "@/components/staff/OrderCard";
import { StaffShell } from "@/components/staff/StaffShell";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

type Filter = "open" | "mine" | "all" | "escalated";
const QUEUE_KEY = "tg_staff_ack_queue";

export default function Board() {
  const { ready, authFetch } = useStaffAuth();
  const [orders, setOrders] = useState<BoardOrder[]>([]);
  const [filter, setFilter] = useState<Filter>("open");
  const [muted, setMuted] = useState(false);
  const [offlineCount, setOfflineCount] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const seen = useRef<Set<string>>(new Set());

  const alertSoundAndVibrate = useCallback(() => {
    if (muted) return;
    try {
      navigator.vibrate?.([150, 80, 150]);
      const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.frequency.value = 880;
      g.gain.value = 0.1;
      o.start();
      o.stop(ctx.currentTime + 0.2);
    } catch {
      /* ignore audio errors */
    }
  }, [muted]);

  const flushOfflineQueue = useCallback(async () => {
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      const q = raw ? (JSON.parse(raw) as Array<{ id: string; status: string }>) : [];
      if (q.length === 0) {
        setOfflineCount(0);
        return;
      }
      const remaining: Array<{ id: string; status: string }> = [];
      for (const item of q) {
        try {
          const res = await authFetch(`/api/staff/orders/${item.id}/status`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: item.status }),
          });
          if (!res.ok && res.status >= 500) remaining.push(item);
        } catch {
          remaining.push(item);
        }
      }
      localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
      setOfflineCount(remaining.length);
    } catch {
      /* ignore */
    }
  }, [authFetch]);

  const load = useCallback(async () => {
    if (!ready) return;
    await flushOfflineQueue();
    try {
      const res = await authFetch("/api/staff/orders");
      if (!res.ok) return;
      const data = await res.json();
      const list: BoardOrder[] = data.orders ?? [];
      for (const o of list) {
        if (!seen.current.has(o.id) && seen.current.size > 0) alertSoundAndVibrate();
        seen.current.add(o.id);
      }
      setOrders(list);
    } catch {
      /* offline tolerance: keep existing list */
    }
  }, [ready, authFetch, alertSoundAndVibrate, flushOfflineQueue]);

  useEffect(() => {
    if (!ready) return;
    void load();
    const iv = setInterval(load, 2500);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(iv);
      clearInterval(tick);
    };
  }, [ready, load]);

  async function onStatus(id: string, status: string) {
    try {
      const res = await authFetch(`/api/staff/orders/${id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok && res.status >= 500) throw new Error("server");
    } catch {
      const raw = localStorage.getItem(QUEUE_KEY);
      const q = raw ? (JSON.parse(raw) as Array<{ id: string; status: string }>) : [];
      q.push({ id, status });
      localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
      setOfflineCount(q.length);
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
      return;
    }
    void load();
  }

  if (!ready) return null;

  let myId = "";
  try {
    myId = JSON.parse(sessionStorage.getItem("tg_staff_principal") ?? "{}").id ?? "";
  } catch {
    /* ignore */
  }

  const escalatedOrders = orders.filter((o) => {
    const isRec = o.status === "received" || o.status === "new";
    const sec = Math.floor((nowMs - new Date(o.submitted_at).getTime()) / 1000);
    return o.needs_attention || (isRec && sec >= 90);
  });

  const visible = orders.filter((o) => {
    if (filter === "open") return o.status !== "delivered" && o.status !== "cancelled";
    if (filter === "mine") return o.assigned_to === myId;
    if (filter === "escalated") return escalatedOrders.some((e) => e.id === o.id);
    return true;
  });

  return (
    <StaffShell>
      {escalatedOrders.length > 0 ? (
        <div className="sticky top-24 z-10 mb-3 rounded-xl bg-destructive px-4 py-3 text-sm font-bold text-destructive-foreground shadow-md">
          ⚠ {escalatedOrders.length} order(s) need attention (&gt;90s unacknowledged)
        </div>
      ) : null}

      {offlineCount > 0 ? (
        <div className="mb-3 rounded-lg border bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          Offline queue: {offlineCount} update(s) will sync automatically when online.
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(["open", "mine", "escalated", "all"] as Filter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`tap rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize ${
                filter === f ? "border-primary bg-primary text-primary-foreground" : "bg-card"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <Button size="sm" variant="outline" onClick={() => setMuted((m) => !m)}>
          {muted ? "Unmute" : "Mute"}
        </Button>
      </div>

      {visible.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No orders in this view.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((o) => (
            <OrderCard key={o.id} order={o} nowMs={nowMs} onStatus={onStatus} />
          ))}
        </div>
      )}
    </StaffShell>
  );
}
