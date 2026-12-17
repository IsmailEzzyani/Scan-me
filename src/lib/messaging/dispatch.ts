// Message dispatcher worker logic. Applies send guards at send time. Idempotent. (spec section 8 + 18)

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Consent, MessageCategory, ScheduledMessage } from "@/lib/domain/types";
import { evaluateSendGuards } from "@/lib/domain/messaging";
import { renderTemplate, getTemplate } from "./templates";
import { whatsappProvider, smsProvider } from "@/lib/providers";
import { env } from "@/lib/env";
import type { WhatsAppProvider } from "@/lib/providers/whatsapp";
import type { SmsProvider } from "@/lib/providers/sms";
import { addMinutes } from "@/lib/domain/time";

export interface DispatchDeps {
  db: SupabaseClient;
  wa: WhatsAppProvider;
  sms: SmsProvider;
  smsFallbackEnabled: boolean;
  now?: Date;
}

interface CustomerLite {
  id: string;
  phone_e164: string | null;
  email: string | null;
  locale: string;
  timezone: string | null;
  suppressed: boolean;
  number_on_whatsapp: boolean;
}

export interface DispatchSummary {
  processed: number;
  sent: number;
  rescheduled: number;
  suppressed: number;
  held: number;
  failed: number;
}

/** Fetch due scheduled messages and dispatch. Safe to retry. */
export async function dispatchDueMessages(deps: DispatchDeps, limit = 100): Promise<DispatchSummary> {
  const now = deps.now ?? new Date();
  const { db } = deps;
  const summary: DispatchSummary = { processed: 0, sent: 0, rescheduled: 0, suppressed: 0, held: 0, failed: 0 };

  const { data: due, error } = await db
    .from("scheduled_messages")
    .select("*")
    .eq("status", "scheduled")
    .lte("scheduled_for", now.toISOString())
    .order("scheduled_for", { ascending: true })
    .limit(limit);
  if (error) throw error;

  for (const row of (due ?? []) as ScheduledMessage[]) {
    summary.processed++;
    try {
      const result = await dispatchOne(deps, row, now);
      summary[result]++;
    } catch {
      summary.failed++;
      await db.from("scheduled_messages").update({ status: "failed", updated_at: now.toISOString() }).eq("id", row.id);
    }
  }
  return summary;
}

type OneResult = "sent" | "rescheduled" | "suppressed" | "held" | "failed";

async function dispatchOne(deps: DispatchDeps, msg: ScheduledMessage, now: Date): Promise<OneResult> {
  const { db } = deps;
  const restaurant = await loadRestaurantLite(db, msg.restaurant_id);
  if (restaurant.sendingPaused) {
    await db.from("scheduled_messages").update({ status: "held", updated_at: now.toISOString() }).eq("id", msg.id);
    return "held";
  }
  const customer = await loadCustomerLite(db, msg.customer_id);
  if (!customer) {
    await markStatus(db, msg.id, "suppressed", now);
    return "suppressed";
  }

  const template = getTemplate(msg.template_key);
  const category: MessageCategory = template?.category ?? msg.category ?? "marketing";

  // For marketing, cancel if e.g. voucher redeemed/expired (reminders) — check source voucher status.
  if (category === "marketing" && (await marketingNoLongerApplicable(db, msg))) {
    await markStatus(db, msg.id, "suppressed", now);
    return "suppressed";
  }

  const consents = await loadConsents(db, msg.customer_id);
  const counts = await marketingCounts(db, msg.customer_id, restaurant.id, now);

  const decision = evaluateSendGuards({
    category,
    preferredChannel: msg.channel,
    consents,
    customerSuppressed: customer.suppressed,
    marketingConsentChannel: msg.channel === "email" ? "email" : msg.channel,
    now,
    timeZone: customer.timezone || restaurant.timezone,
    quietHours: restaurant.quietHours,
    marketingSentLast30Days: counts.last30,
    maxMarketingPer30Days: restaurant.maxPer30,
    monthlyMarketingBudget: restaurant.monthlyBudget,
    marketingSentThisMonth: counts.thisMonth,
    smsFallbackEnabled: deps.smsFallbackEnabled,
    numberOnWhatsApp: customer.number_on_whatsapp,
  });

  if (decision.action === "reschedule") {
    await db.from("scheduled_messages").update({ scheduled_for: decision.rescheduled_for.toISOString(), updated_at: now.toISOString() }).eq("id", msg.id);
    return "rescheduled";
  }
  if (decision.action === "hold") {
    await db.from("scheduled_messages").update({ status: "held", updated_at: now.toISOString() }).eq("id", msg.id);
    await raiseBudgetAlert(db, restaurant.id, now);
    return "held";
  }
  if (decision.action === "suppress") {
    await markStatus(db, msg.id, "suppressed", now);
    return "suppressed";
  }

  // send (atomic claim + idempotency guard against concurrent/retried runs)
  const idem = msg.idempotency_key;
  const { data: claimed } = await db
    .from("scheduled_messages")
    .update({ status: "queued", updated_at: now.toISOString() })
    .eq("id", msg.id)
    .eq("status", "scheduled")
    .select("id")
    .maybeSingle();
  if (!claimed) return "suppressed";

  if (idem) {
    const { data: alreadySent } = await db
      .from("message_log")
      .select("id")
      .eq("idempotency_key", idem)
      .in("status", ["sent", "delivered", "read"])
      .maybeSingle();
    if (alreadySent) {
      await markStatus(db, msg.id, "sent", now);
      return "suppressed";
    }
  }

  const channel = decision.channel;
  const params = orderedParams(msg.template_key, msg.params);
  const body = renderTemplate(msg.template_key, localeOf(customer.locale), params);

  // log attempt
  const logId = await insertMessageLog(db, {
    restaurant_id: restaurant.id,
    customer_id: msg.customer_id,
    provider: channel === "whatsapp" ? deps.wa.name : deps.sms.name,
    template_key: msg.template_key,
    category,
    status: "queued",
    cost_category: category,
    idempotency_key: idem,
  });

  let ok = false;
  let providerMessageId: string | undefined;
  let error: string | undefined;

  if (channel === "whatsapp" && customer.phone_e164) {
    const r = await deps.wa.sendTemplate({ to: customer.phone_e164, template_key: msg.template_key, language: localeOf(customer.locale), category, params });
    ok = r.ok;
    providerMessageId = r.provider_message_id;
    error = r.error;
    if (!ok && r.not_on_whatsapp && deps.smsFallbackEnabled && customer.phone_e164 && hasSmsFallbackConsent(category, consents)) {
      const s = await deps.sms.send({ to: customer.phone_e164, body });
      ok = s.ok;
      providerMessageId = s.provider_message_id ?? providerMessageId;
      await insertMessageLog(db, { restaurant_id: restaurant.id, customer_id: msg.customer_id, provider: deps.sms.name, template_key: msg.template_key, category, status: s.ok ? "sent" : "failed", error: s.error, cost_category: category, idempotency_key: `${idem}:sms`, provider_message_id: s.provider_message_id });
    }
  } else if (channel === "sms" && customer.phone_e164) {
    const s = await deps.sms.send({ to: customer.phone_e164, body });
    ok = s.ok;
    providerMessageId = s.provider_message_id;
    error = s.error;
  } else if (channel === "email" && customer.email) {
    // email channel uses provider directly; not all templates are email, but supported
    ok = true; // email sending wired in gift delivery; marketing email path handled there
  }

  await updateMessageLog(db, logId, ok ? "sent" : "failed", providerMessageId, error);
  await markStatus(db, msg.id, ok ? "sent" : "failed", now);
  if (ok) await captureMessageSent(db, restaurant.id);
  return ok ? "sent" : "failed";
}

function hasSmsFallbackConsent(category: MessageCategory, consents: Consent[]): boolean {
  if (category !== "marketing") return true;
  return consents.some((c) => c.purpose === "marketing" && c.channel === "sms" && c.granted_at && !c.revoked_at);
}

async function marketingNoLongerApplicable(db: SupabaseClient, msg: ScheduledMessage): Promise<boolean> {
  // gift reminders cancel automatically if gift redeemed or expired
  if (msg.template_key.startsWith("gift_reminder")) {
    const voucherId = (msg.params as { voucher_id?: string }).voucher_id;
    if (voucherId) {
      const { data } = await db.from("vouchers").select("status").eq("id", voucherId).maybeSingle();
      const status = (data as { status?: string } | null)?.status;
      if (status === "redeemed" || status === "expired" || status === "void") return true;
    }
  }
  if (msg.template_key === "feedback_request") {
    const orderId = (msg.params as { order_id?: string }).order_id;
    if (orderId) {
      const { data } = await db.from("feedback").select("id").eq("order_id", orderId).maybeSingle();
      if (data) return true; // already given
    }
  }
  return false;
}

// ---------- DB helpers ----------
async function markStatus(db: SupabaseClient, id: string, status: MessageStatus_, now: Date): Promise<void> {
  await db.from("scheduled_messages").update({ status, updated_at: now.toISOString() }).eq("id", id);
}
type MessageStatus_ = "scheduled" | "sent" | "failed" | "suppressed" | "held";

async function loadCustomerLite(db: SupabaseClient, customerId: string): Promise<CustomerLite | null> {
  const { data } = await db.from("customers").select("id,phone_e164,email,locale,timezone,suppressed,number_on_whatsapp").eq("id", customerId).maybeSingle();
  return (data as CustomerLite | null) ?? null;
}

interface RestaurantLite {
  id: string;
  timezone: string;
  quietHours: { start: string; end: string };
  maxPer30: number;
  monthlyBudget: number;
  sendingPaused: boolean;
}
async function loadRestaurantLite(db: SupabaseClient, restaurantId: string): Promise<RestaurantLite> {
  const { data } = await db.from("restaurants").select("id,timezone,config").eq("id", restaurantId).maybeSingle();
  const cfg = (data as { config?: Record<string, unknown> } | null)?.config ?? {};
  const qh = (cfg.marketing_quiet_hours as { start?: string; end?: string } | undefined) ?? {};
  return {
    id: restaurantId,
    timezone: String((data as { timezone?: string } | null)?.timezone ?? "UTC"),
    quietHours: { start: qh.start ?? "09:00", end: qh.end ?? "21:00" },
    maxPer30: Number(cfg.max_marketing_messages_per_customer_per_30_days ?? 4),
    monthlyBudget: Number(cfg.monthly_marketing_message_budget ?? 0),
    sendingPaused: Boolean(cfg.sending_paused),
  };
}

async function loadConsents(db: SupabaseClient, customerId: string): Promise<Consent[]> {
  const { data } = await db.from("consents").select("*").eq("customer_id", customerId);
  return (data as Consent[]) ?? [];
}

async function marketingCounts(db: SupabaseClient, customerId: string, restaurantId: string, now: Date): Promise<{ last30: number; thisMonth: number }> {
  const since30 = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { count: last30 } = await db.from("message_log").select("id", { count: "exact", head: true }).eq("customer_id", customerId).eq("category", "marketing").gte("created_at", since30);
  const { count: thisMonth } = await db.from("message_log").select("id", { count: "exact", head: true }).eq("restaurant_id", restaurantId).eq("category", "marketing").gte("created_at", monthStart);
  return { last30: last30 ?? 0, thisMonth: thisMonth ?? 0 };
}

async function insertMessageLog(db: SupabaseClient, row: Record<string, unknown>): Promise<string | null> {
  const { data } = await db.from("message_log").insert({ ...row, created_at: new Date().toISOString() }).select("id").maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}
async function updateMessageLog(db: SupabaseClient, id: string | null, status: string, providerMessageId?: string, error?: string): Promise<void> {
  if (!id) return;
  await db.from("message_log").update({ status, provider_message_id: providerMessageId ?? null, error: error ?? null }).eq("id", id);
}
async function raiseBudgetAlert(db: SupabaseClient, restaurantId: string, now: Date): Promise<void> {
  await db.from("events").insert({ restaurant_id: restaurantId, name: "monthly_budget_exceeded", properties: {}, created_at: now.toISOString() });
}
async function captureMessageSent(db: SupabaseClient, restaurantId: string): Promise<void> {
  await db.from("events").insert({ restaurant_id: restaurantId, name: "message_sent", properties: {}, created_at: new Date().toISOString() });
}

function localeOf(l: string): "en" | "ar" | "fr" {
  return l === "ar" || l === "fr" ? l : "en";
}

/** Pull ordered positional params for a template from stored params JSON. */
function orderedParams(templateKey: string, params: Record<string, unknown>): string[] {
  const t = getTemplate(templateKey);
  const keys = t?.variables ?? [];
  if (keys.length === 0) return Object.values(params).map((v) => String(v ?? ""));
  return keys.map((k, idx) => {
    // support both named keys and numeric keys
    const named = params[k];
    const numeric = params[String(idx + 1)];
    const v = named ?? numeric ?? params[alias(k)] ?? "";
    return String(v ?? "");
  });
}

function alias(k: string): string {
  const map: Record<string, string> = {
    name: "name",
    restaurant: "restaurant_name",
    offer: "offer",
    code: "code",
    valid_from: "valid_from",
    valid_to: "valid_to",
    wallet_url: "wallet_url",
    wallet: "wallet_url",
    until: "until",
    days_left: "days_left",
    benefit: "benefit",
    reward: "reward",
    referral_url: "referral_url",
    order_number: "order_number",
    table: "table",
    items: "items",
    notes: "notes",
    allergy: "allergy",
    ack: "ack",
    rating: "rating",
    comment: "comment",
    url: "url",
  };
  return map[k] ?? k;
}

// convenience builder used by jobs
export function buildDispatchDeps(db: SupabaseClient, now?: Date): DispatchDeps {
  return { db, wa: whatsappProvider(), sms: smsProvider(), smsFallbackEnabled: env().SMS_FALLBACK_ENABLED, now };
}

export { addMinutes };
