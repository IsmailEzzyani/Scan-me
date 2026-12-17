"use client";

import { useEffect, useState, use } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { kitchenView, normalizeOrderStatus, ORDER_STATUS_FLOW, type OrderStatus } from "@/lib/domain/orders";

interface OrderInfo { id: string; number: number; status: OrderStatus; needs_attention: boolean; subtotal: number; }

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations("order");
  const [order, setOrder] = useState<OrderInfo | null>(null);
  const [delivered, setDelivered] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      try {
        const res = await fetch(`/api/orders/${id}`);
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setOrder(data.order);
        setDelivered(!!data.deliveredOrBoardAck);
        setReconnecting(false);
      } catch {
        if (!cancelled) setReconnecting(true);
      }
    }
    void poll();
    const iv = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(iv); };
  }, [id]);

  async function triggerGuestAction(kind: "waiter" | "bill") {
    let sessionId = "";
    try {
      sessionId = JSON.parse(sessionStorage.getItem("tg_session") ?? "{}").sessionId ?? "";
    } catch {
      /* ignore */
    }
    if (!sessionId) return;
    const url = kind === "bill" ? "/api/bill/request" : "/api/waiters/call";
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    if (res.ok) {
      setActionNotice(kind === "bill" ? "Bill requested — your waiter is coming." : "Waiter pinged.");
    }
  }

  const view = order ? kitchenView({ status: order.status, deliveredOrBoardAck: delivered, needsAttention: order.needs_attention }) : "sending";
  const curStatus = order ? normalizeOrderStatus(order.status) : "received";
  const curIdx = ORDER_STATUS_FLOW.indexOf(curStatus);

  const label =
    view === "sent_to_kitchen" ? t("sent_to_kitchen") :
    view === "confirmed" ? t("confirmed") :
    view === "served" ? t("served") :
    view === "delivered" ? "Delivered" :
    view === "please_call_waiter" ? "Waiter hasn't acknowledged yet — pinging them" :
    t("sending");

  return (
    <AppShell>
      <section className="flex flex-col gap-4 py-4 text-center">
        <h1 className="text-xl font-bold">{t("confirm_title")}</h1>
        {order ? <p className="text-sm font-medium text-muted-foreground">Order #{order.number} · Pay at table</p> : null}

        {reconnecting ? (
          <p className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-medium text-amber-900">
            Reconnecting… showing last known status.
          </p>
        ) : null}

        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <p className="text-lg font-bold" aria-live="polite">{label}</p>
          <div className="mt-4 flex items-center gap-1 text-[11px]">
            {ORDER_STATUS_FLOW.map((step, i) => {
              const done = curStatus !== "cancelled" && i <= curIdx;
              return (
                <div key={step} className={`flex-1 rounded-md py-1.5 font-semibold capitalize ${done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                  {step}
                </div>
              );
            })}
          </div>
        </div>

        {view === "please_call_waiter" ? (
          <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">
            {t("call_waiter")}
          </p>
        ) : null}

        {actionNotice ? <p className="text-xs font-medium text-primary">{actionNotice}</p> : null}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => triggerGuestAction("waiter")}>Call waiter</Button>
          <Button variant="outline" onClick={() => triggerGuestAction("bill")}>Request bill</Button>
        </div>

        <Link href={`/feedback/${id}`} className="block"><Button className="w-full">{t("rate")}</Button></Link>
      </section>
    </AppShell>
  );
}
