import { adminClient } from "@/lib/db/supabase";
import { verifyWhatsAppSignature, verifyWebhookChallenge } from "@/lib/providers/whatsapp";
import { parseAcknowledgement } from "@/lib/domain/orders";
import { isOptOutKeyword } from "@/lib/domain/messaging";
import { env, staffWhatsappNumbers } from "@/lib/env";
import { whatsappProvider, smsProvider } from "@/lib/providers";
import { json } from "@/lib/http";

// GET: Meta webhook verification. (spec section 15 + 16)
export async function GET(req: Request) {
  const url = new URL(req.url);
  const result = verifyWebhookChallenge(url.searchParams, env().WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? "");
  if (result.ok) return new Response(result.challenge, { status: 200 });
  return new Response("forbidden", { status: 403 });
}

// POST: signed inbound + status webhooks. Verify signature. Idempotent. (spec section 10 + 16)
export async function POST(req: Request) {
  const raw = await req.text();
  const signature = req.headers.get("x-hub-signature-256");
  const secret = env().WHATSAPP_APP_SECRET ?? "";
  // In mock mode (no secret configured) skip; in production require valid signature.
  if (secret && !verifyWhatsAppSignature(raw, signature, secret)) {
    return new Response("invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ ok: true }); // ack to avoid retries on malformed
  }

  const db = adminClient();
  await processPayload(db, payload);
  return json({ ok: true }); // always 200 to stop provider retries after we've recorded
}

async function processPayload(db: ReturnType<typeof adminClient>, payload: unknown): Promise<void> {
  const entries = (payload as { entry?: unknown[] }).entry ?? [];
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] }).changes ?? [];
    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> }).value ?? {};

      // ---- message status updates ----
      const statuses = (value.statuses as unknown[] | undefined) ?? [];
      for (const s of statuses) {
        const st = s as { id?: string; status?: string; recipient_id?: string; timestamp?: string; errors?: unknown };
        await applyStatusUpdate(db, st);
      }

      // ---- inbound messages ----
      const messages = (value.messages as unknown[] | undefined) ?? [];
      for (const m of messages) {
        const msg = m as { from?: string; id?: string; type?: string; text?: { body?: string }; button?: { text?: string; payload?: string } };
        const from = (msg.from ?? "").replace(/[^\d+]/g, "");
        const e164 = from.startsWith("+") ? from : `+${from}`;
        const body = msg.text?.body ?? msg.button?.text ?? msg.button?.payload ?? "";
        if (!from) continue;

        // dedupe inbound by provider message id
        if (msg.id) {
          const { data: seen } = await db.from("message_log").select("id").eq("provider_message_id", msg.id).eq("status", "inbound").maybeSingle();
          if (seen) continue;
          await db.from("message_log").insert({ provider_message_id: msg.id, provider: "whatsapp", template_key: "inbound", category: "utility", status: "inbound", created_at: new Date().toISOString() });
        }

        const staffNumbers = staffWhatsappNumbers().map((n) => n.replace(/[^\d+]/g, "").replace(/^\+/, ""));
        const fromDigits = e164.replace(/^\+/, "");
        const isStaff = staffNumbers.some((n) => n === fromDigits || n === e164 || n === from);

        if (isStaff) {
          await handleStaffInbound(db, e164, body);
        } else {
          await handleCustomerInbound(db, e164, body);
        }
      }
    }
  }
}

async function handleStaffInbound(db: ReturnType<typeof adminClient>, staffNumber: string, body: string): Promise<void> {
  const ack = parseAcknowledgement(body);
  if (!ack.matched || ack.orderNumber == null) return;
  const { data: order } = await db.from("orders").select("id,restaurant_id,status").eq("number", ack.orderNumber).maybeSingle();
  if (!order) return;
  if (order.status === "acknowledged" || order.status === "preparing" || order.status === "served") return; // idempotent
  const now = new Date().toISOString();
  await db.from("orders").update({ status: "acknowledged", acknowledged_at: now, needs_attention: false, updated_at: now }).eq("id", order.id);
  await db.from("order_notifications").update({ status: "acknowledged", acknowledged_at: now }).eq("order_id", order.id).eq("staff_number_ref", normalizeNum(staffNumber));
  await db.from("events").insert({ restaurant_id: order.restaurant_id, name: "order_acknowledged", properties: {}, created_at: now });
}

function normalizeNum(n: string): string {
  return n.replace(/[^\d+]/g, "");
}

async function handleCustomerInbound(db: ReturnType<typeof adminClient>, phoneE164: string, body: string): Promise<void> {
  // opt-out keywords (multilingual)
  if (isOptOutKeyword(body)) {
    const { data: customer } = await db.from("customers").select("id,restaurant_id,locale").eq("phone_e164", phoneE164).maybeSingle();
    if (!customer) return;
    const now = new Date().toISOString();
    await db.from("consents").update({ revoked_at: now }).eq("customer_id", customer.id).eq("purpose", "marketing").is("revoked_at", null);
    await db.from("customers").update({ suppressed: true, updated_at: now }).eq("id", customer.id);
    await db.from("scheduled_messages").update({ status: "suppressed", updated_at: now }).eq("customer_id", customer.id).eq("category", "marketing").eq("status", "scheduled");
    await db.from("events").insert({ restaurant_id: customer.restaurant_id, name: "opt_out", properties: {}, created_at: now });
    // send ONE confirmation (transactional-ish; not marketing content)
    const locale = (customer.locale === "ar" || customer.locale === "fr" ? customer.locale : "en") as "en" | "ar" | "fr";
    const confirm: Record<typeof locale, string> = {
      en: "You've been unsubscribed from offers. You'll still get your gift and order messages.",
      ar: "تم إيقاف العروض. ستظل تستقبل رسائل الهدية والطلبات.",
      fr: "Vous ne recevrez plus d'offres. Vous recevrez toujours votre cadeau et vos messages de commande.",
    };
    try {
      await whatsappProvider().sendText(phoneE164, confirm[locale]);
    } catch {
      await smsProvider().send({ to: phoneE164, body: confirm[locale] });
    }
  }
}

async function applyStatusUpdate(db: ReturnType<typeof adminClient>, st: { id?: string; status?: string; timestamp?: string }): Promise<void> {
  if (!st.id) return;
  const statusMap: Record<string, string> = { sent: "sent", delivered: "delivered", read: "read", failed: "failed" };
  const status = statusMap[st.status ?? ""] ?? st.status ?? "";
  const ts = st.timestamp ? new Date(parseInt(st.timestamp, 10) * 1000).toISOString() : new Date().toISOString();

  // message_log
  const patch: Record<string, unknown> = { status };
  if (status === "delivered") patch.delivered_at = ts;
  if (status === "read") patch.read_at = ts;
  await db.from("message_log").update(patch).eq("provider_message_id", st.id);

  // order_notifications
  const orderPatch: Record<string, unknown> = { status: status === "read" ? "delivered" : status };
  if (status === "delivered") orderPatch.delivered_at = ts;
  await db.from("order_notifications").update(orderPatch).eq("provider_message_id", st.id);
}
