// Job: order-escalation. Per-order delayed check; if unacknowledged after timeout -> escalate. (spec section 10 + 15)
import { adminClient } from "@/lib/db/supabase";
import { evaluateEscalation } from "@/lib/domain/orders";
import { whatsappProvider } from "@/lib/providers";
import { staffWhatsappNumbers } from "@/lib/env";
import { emitAlert } from "@/lib/alerts";

export async function runOrderEscalation(now = new Date()) {
  const db = adminClient();
  const { data: restaurants } = await db.from("restaurants").select("id,config");
  let escalated = 0;

  for (const r of restaurants ?? []) {
    const cfg = (r.config ?? {}) as Record<string, unknown>;
    const timeout = Number(cfg.order_ack_timeout_seconds ?? 90);
    const numbers = (cfg.staff_whatsapp_numbers as string[] | undefined) ?? staffWhatsappNumbers();

    const { data: orders } = await db
      .from("orders")
      .select("id,status,submitted_at,acknowledged_at,needs_attention,number,table_id")
      .eq("restaurant_id", r.id)
      .eq("status", "received");

    for (const o of orders ?? []) {
      const decision = evaluateEscalation({
        status: o.status,
        submittedAt: new Date(o.submitted_at),
        acknowledgedAt: o.acknowledged_at ? new Date(o.acknowledged_at) : null,
        now,
        orderAckTimeoutSeconds: timeout,
        alreadyEscalated: o.needs_attention,
      });
      if (decision.action !== "escalate") continue;

      await db.from("orders").update({ needs_attention: true, updated_at: now.toISOString() }).eq("id", o.id);

      const wa = whatsappProvider();
      // resend to same number + alert second number (utility staff template re-send; no PII)
      const { data: notifs } = await db.from("order_notifications").select("staff_number_ref").eq("order_id", o.id);
      const firstNum = (notifs?.[0] as { staff_number_ref?: string } | undefined)?.staff_number_ref ?? numbers[0];
      const secondNum = numbers.find((n) => n !== firstNum) ?? numbers[1];
      if (firstNum) await wa.sendText(firstNum, `RESEND order ${o.number}: please acknowledge (reply OK ${o.number} / تم ${o.number} / REÇU ${o.number}).`);
      if (secondNum) await wa.sendText(secondNum, `ALERT order ${o.number} not acknowledged within timeout.`);

      await db.from("events").insert({ restaurant_id: r.id, name: "order_escalated", properties: { order_number: o.number }, created_at: now.toISOString() });
      await emitAlert(db, r.id, "escalation", { order_id: o.id, order_number: o.number });
      escalated++;
    }
  }
  return { escalated };
}
