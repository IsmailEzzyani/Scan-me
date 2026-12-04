"use client";

import { useEffect, useState, use } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { kitchenView, type OrderStatus } from "@/lib/domain/orders";

interface OrderInfo { id: string; number: number; status: OrderStatus; needs_attention: boolean; subtotal: number; }

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations("order");
  const [order, setOrder] = useState<OrderInfo | null>(null);
  const [delivered, setDelivered] = useState(false);

  // Poll public-safe status. (Supabase Realtime is used on the staff board; guest gets a light status.)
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
      } catch { /* keep last */ }
    }
    void poll();
    const iv = setInterval(poll, 3000);
    return () => { cancelled = true; clearInterval(iv); };
  }, [id]);

  const view = order ? kitchenView({ status: order.status, deliveredOrBoardAck: delivered, needsAttention: order.needs_attention }) : "sending";
  const label =
    view === "sent_to_kitchen" ? t("sent_to_kitchen") :
    view === "confirmed" ? t("confirmed") :
    view === "served" ? t("served") :
    view === "please_call_waiter" ? t("call_waiter") : t("sending");

  return (
    <AppShell>
      <section className="flex flex-col gap-4 py-6 text-center">
        <h1 className="text-xl font-bold">{t("confirm_title")}</h1>
        {order ? <p className="text-sm text-muted-foreground">#{order.number}</p> : null}
        <div className="rounded-lg border bg-card p-4"><p className="text-lg font-semibold" aria-live="polite">{label}</p></div>
        {view === "please_call_waiter" ? <p role="alert" className="text-destructive">{t("call_waiter")}</p> : null}
        <Link href={`/feedback/${id}`} className="block"><Button className="w-full">{t("rate")}</Button></Link>
      </section>
    </AppShell>
  );
}
