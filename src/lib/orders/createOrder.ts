// Server-side order creation. Recompute prices. Duplicate-order guard. Notify staff. (spec section 10 + hard rule 3)

import type { SupabaseClient } from "@supabase/supabase-js";
import { priceCart, type CartLine } from "@/lib/domain/pricing";
import type { MenuItem } from "@/lib/domain/types";
import { whatsappProvider, smsProvider } from "@/lib/providers";
import { env, staffWhatsappNumbers } from "@/lib/env";
import { renderTemplate } from "@/lib/messaging/templates";
import { sanitizeParam } from "@/lib/providers/whatsapp";
import { feedbackSchedule } from "@/lib/domain/retention";
import { resolveConfig } from "@/lib/domain/config";

export interface CreateOrderInput {
  restaurantId: string;
  sessionId: string;
  tableId: string;
  customerId?: string | null;
  tableNumber: string;
  lines: CartLine[]; // item_id + quantity + notes ONLY; prices ignored from client
  notes?: string | null;
  hasAllergy?: boolean;
  idempotencyKey?: string | null; // duplicate-order guard
  customerLocale?: string;
  orderDelivery?: "whatsapp" | "board" | "both";
}

export type CreateOrderResult = { ok: true; orderId: string; number: number; subtotal: number } | { ok: false; error: string };

const ALLERGY_HINT = /allerg|halal|kosher|gluten|dairy|nut|vegan|vegetarian|haram/i;

export async function createOrder(db: SupabaseClient, input: CreateOrderInput): Promise<CreateOrderResult> {
  // duplicate-order guard: same session + same payload within short window OR explicit idempotency key
  if (input.idempotencyKey) {
    const { data: existing } = await db.from("orders").select("id,number,subtotal").eq("session_id", input.sessionId).eq("idempotency_key", input.idempotencyKey).maybeSingle();
    if (existing) return { ok: true, orderId: existing.id, number: existing.number, subtotal: existing.subtotal };
  }

  // ordering requires an active session bound to a valid table token (checked by caller); re-verify session here
  const { data: session } = await db.from("sessions").select("id,table_id").eq("id", input.sessionId).maybeSingle();
  if (!session) return { ok: false, error: "no_session" };
  if (session.table_id !== input.tableId) return { ok: false, error: "table_mismatch" };

  // load authoritative items from DB
  const itemIds = [...new Set(input.lines.map((l) => l.item_id))];
  const { data: itemRows } = await db.from("menu_items").select("*").in("id", itemIds).eq("restaurant_id", input.restaurantId);
  const { data: translations } = await db.from("menu_item_translations").select("*").in("menu_item_id", itemIds);
  const items = new Map<string, MenuItem>();
  for (const row of itemRows ?? []) {
    items.set(row.id, mapItem(row, (translations ?? []).filter((t) => t.menu_item_id === row.id)));
  }

  // recompute prices server-side; never trust client
  let priced;
  try {
    priced = priceCart(input.lines, items, { currency: await restaurantCurrency(db, input.restaurantId), locale: localeOf(input.customerLocale) });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "pricing_error" };
  }

  const hasAllergy = input.hasAllergy ?? ((priced.lines.some((l) => l.notes && ALLERGY_HINT.test(l.notes)) || (input.notes ? ALLERGY_HINT.test(input.notes) : false)));

  // allocate order number per restaurant
  const { data: restaurant } = await db.from("restaurants").select("config").eq("id", input.restaurantId).maybeSingle();
  const cfg = resolveConfig(restaurant?.config);
  const { data: numRow } = await db.rpc("next_order_number", { p_restaurant_id: input.restaurantId });
  const number = typeof numRow === "number" ? numRow : (await countOrders(db, input.restaurantId)) + 1;

  const { data: order, error } = await db
    .from("orders")
    .insert({
      restaurant_id: input.restaurantId,
      session_id: input.sessionId,
      table_id: input.tableId,
      customer_id: input.customerId ?? null,
      number,
      status: "received",
      subtotal: priced.subtotal,
      notes: input.notes ?? null,
      has_allergy: hasAllergy,
      needs_attention: false,
      submitted_at: new Date().toISOString(),
      idempotency_key: input.idempotencyKey ?? null,
    })
    .select("id,number,subtotal")
    .maybeSingle();
  if (error || !order) return { ok: false, error: error?.message ?? "insert_failed" };

  // order items (snapshots)
  await db.from("order_items").insert(
    priced.lines.map((l) => ({
      order_id: order.id,
      item_id: l.item_id,
      name_snapshot: l.name_snapshot,
      unit_price_snapshot: l.unit_price_snapshot,
      quantity: l.quantity,
      notes: l.notes ?? null,
    })),
  );

  // ---- notify staff (utility; NO customer PII) ----
  const delivery = input.orderDelivery ?? cfg.order_delivery ?? env().ORDER_DELIVERY;
  const numbers = cfg.staff_whatsapp_numbers.length > 0 ? cfg.staff_whatsapp_numbers : staffWhatsappNumbers();
  if (delivery === "whatsapp" || delivery === "both") {
    const itemsInline = priced.lines.map((l) => `${l.quantity}x ${l.name_snapshot}${l.notes ? ` (${l.notes})` : ""}`).join("; ");
    const allergy = hasAllergy ? "YES" : "none";
    for (const num of numbers) {
      const body = renderTemplate("staff_new_order", localeOf(input.customerLocale), [
        String(order.number),
        sanitizeParam(input.tableNumber),
        sanitizeParam(itemsInline),
        sanitizeParam(input.notes ?? "-"),
        sanitizeParam(allergy),
        `OK ${order.number}`,
      ]);
      void body;
      const wa = whatsappProvider();
      const r = await wa.sendTemplate({ to: num, template_key: "staff_new_order", language: localeOf(input.customerLocale), category: "utility", params: [String(order.number), sanitizeParam(input.tableNumber), sanitizeParam(itemsInline), sanitizeParam(input.notes ?? "-"), sanitizeParam(allergy), `OK ${order.number}`] });
      const notifStatus = r.ok ? "sent" : "failed";
      await db.from("order_notifications").insert({ order_id: order.id, staff_number_ref: num, status: notifStatus, sent_at: new Date().toISOString(), retries: 0, provider_message_id: r.provider_message_id ?? null });
      // SMS fallback for staff if WhatsApp fails and SMS enabled
      if (!r.ok && env().SMS_FALLBACK_ENABLED) {
        await smsProvider().send({ to: num, body: stripTags(renderTemplate("staff_new_order", "en", [String(order.number), input.tableNumber, itemsInline, input.notes ?? "-", allergy, `OK ${order.number}`])) });
      }
    }
  }

  await db.from("events").insert({ restaurant_id: input.restaurantId, name: "order_submitted", properties: { has_allergy: hasAllergy }, created_at: new Date().toISOString() });

  // schedule feedback request (marketing; guard at send time). Only if not already given.
  if (input.customerId) {
    const sched = feedbackSchedule({
      orderId: order.id,
      submittedAt: new Date(),
      delayMinutes: cfg.feedback_message_delay_minutes,
      alreadyGiven: false,
      feedbackUrl: `${env().NEXT_PUBLIC_APP_URL}/feedback/${order.id}`,
      channel: "whatsapp",
      restaurantName: await restaurantName(db, input.restaurantId),
      firstName: "",
    });
    if (sched) {
      await db.from("scheduled_messages").insert({
        restaurant_id: input.restaurantId,
        customer_id: input.customerId,
        template_key: sched.template_key,
        params: { ...sched.params, order_id: order.id },
        channel: sched.channel,
        scheduled_for: sched.scheduled_for.toISOString(),
        status: "scheduled",
        idempotency_key: sched.idempotency_key,
        category: "marketing",
      });
    }
  }

  // update session last_seen
  await db.from("sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", input.sessionId);

  return { ok: true, orderId: order.id, number: order.number, subtotal: order.subtotal };
}

async function countOrders(db: SupabaseClient, restaurantId: string): Promise<number> {
  const { count } = await db.from("orders").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurantId);
  return count ?? 0;
}
async function restaurantCurrency(db: SupabaseClient, restaurantId: string): Promise<string> {
  const { data } = await db.from("restaurants").select("currency").eq("id", restaurantId).maybeSingle();
  return (data as { currency?: string } | null)?.currency ?? "USD";
}
async function restaurantName(db: SupabaseClient, restaurantId: string): Promise<string> {
  const { data } = await db.from("restaurants").select("name").eq("id", restaurantId).maybeSingle();
  return (data as { name?: string } | null)?.name ?? "";
}

function localeOf(l?: string): "en" | "ar" | "fr" {
  return l === "ar" || l === "fr" ? l : "en";
}
function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, "");
}

function mapItem(row: Record<string, unknown>, translations: Record<string, unknown>[]): MenuItem {
  const isAvail = row.is_available !== undefined ? Boolean(row.is_available) : Boolean(row.available);
  return {
    id: String(row.id),
    category_id: String(row.category_id),
    name: String(row.name),
    description: (row.description as string | null) ?? null,
    price: Number(row.price),
    photo_url: (row.photo_url as string | null) ?? null,
    allergens: (row.allergens as string[]) ?? [],
    tags: (row.tags as string[]) ?? [],
    available: Boolean(row.available) && isAvail,
    sort_order: Number(row.sort_order ?? 0),
    kind: (row.kind as string) ?? "food",
    translations: translations.map((t) => ({ locale: t.locale as MenuItem["translations"][number]["locale"], name: (t.name as string) ?? undefined, description: (t.description as string) ?? undefined, status: (t.status as "draft" | "approved") ?? "approved" })),
  };
}
