// Gift claim + welcome voucher issuance. Only after OTP success. (spec section 5.3, 5.4, 6 + hard rules)

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Voucher } from "@/lib/domain/types";
import { resolveConfig } from "@/lib/domain/config";
import { welcomeGiftTiming, hasExistingWelcomeGift, welcomeGiftAlreadyConsumed } from "@/lib/domain/voucher";
import { generateVoucherCode, generateReferralCode } from "@/lib/domain/codes";
import { normalizePhone, normalizeEmail } from "@/lib/domain/phone";
import { giftReminderSchedules } from "@/lib/domain/retention";
import { signWalletLink } from "@/lib/domain/walletLink";
import { whatsappProvider } from "@/lib/providers";
import { env } from "@/lib/env";
import { renderTemplate } from "@/lib/messaging/templates";
import { formatLocalDate } from "@/lib/domain/time";
import { registerReferral } from "@/lib/vouchers/referral";

export interface ClaimInput {
  restaurantId: string;
  /** short-lived proof from /api/gift/verify-otp */
  verifiedPhoneToken: string;
  name: string;
  phoneRaw: string;
  emailRaw?: string | null;
  defaultCountry?: string;
  birthdayDay?: number | null; // 1-31 (optional)
  birthdayMonth?: number | null; // 1-12 (optional)
  birthdayOptIn?: boolean;
  locale: string;
  acceptTerms: boolean; // required service consent
  marketingConsent: boolean; // optional, unticked
  policyVersion: string;
  source: string;
  ipHash?: string | null;
  referralCode?: string | null;
  deviceFingerprint?: string | null;
  sessionId?: string | null;
  tableId?: string | null;
}

export type ClaimResult =
  | { ok: false; error: string }
  | { ok: true; customerId: string; voucher: Voucher | null; existing: boolean; giftStatus: "issued" | "existing" | "already_consumed"; walletUrl: string };

export async function claimCustomer(db: SupabaseClient, input: ClaimInput): Promise<ClaimResult> {
  if (!input.acceptTerms) return { ok: false, error: "terms_required" };

  // phone must have been OTP-verified; proof bound to phone + restaurant
  const { verifyVerifiedPhone } = await import("@/lib/domain/phoneVerification");
  const proof = verifyVerifiedPhone(input.verifiedPhoneToken, env().SESSION_SECRET);
  if (!proof.ok || proof.restaurant_id !== input.restaurantId) return { ok: false, error: "phone_not_verified" };

  const phone = normalizePhone(input.phoneRaw, (input.defaultCountry ?? "MA") as never);
  const email = input.emailRaw?.trim() ? normalizeEmail(input.emailRaw) : null;
  if (!phone) return { ok: false, error: "invalid_phone" };
  if (phone.e164 !== proof.phone_e164) return { ok: false, error: "phone_not_verified" };
  if (input.emailRaw?.trim() && !email) return { ok: false, error: "invalid_email" };

  const hasBirthday = input.birthdayOptIn !== false && input.birthdayDay != null && input.birthdayMonth != null;
  if (hasBirthday) {
    if (!Number.isInteger(input.birthdayDay) || input.birthdayDay! < 1 || input.birthdayDay! > 31) return { ok: false, error: "invalid_birthday" };
    if (!Number.isInteger(input.birthdayMonth) || input.birthdayMonth! < 1 || input.birthdayMonth! > 12) return { ok: false, error: "invalid_birthday" };
  }

  const { data: restaurant } = await db.from("restaurants").select("*").eq("id", input.restaurantId).maybeSingle();
  if (!restaurant) return { ok: false, error: "no_restaurant" };
  const cfg = resolveConfig(restaurant.config);
  const tz = restaurant.timezone ?? "UTC";

  // duplicate detection by normalized phone OR email (when provided)
  const { data: existingByPhone } = await db.from("customers").select("*").eq("restaurant_id", input.restaurantId).eq("phone_e164", phone.e164).is("deleted_at", null).maybeSingle();
  const existingByEmail = email
    ? (await db.from("customers").select("*").eq("restaurant_id", input.restaurantId).eq("email", email).is("deleted_at", null).maybeSingle()).data
    : null;
  const existing = existingByPhone ?? existingByEmail ?? null;
  const friendIsNewCustomer = !existing;

  const now = new Date();
  let customerId: string;
  let referralCode: string | null = existing?.referral_code ?? null;

  if (existing) {
    customerId = existing.id;
    await db
      .from("customers")
      .update({ name: input.name || existing.name, locale: input.locale, phone_verified_at: now.toISOString(), updated_at: now.toISOString() })
      .eq("id", existing.id);
    // birthday day/month locked after signup; only set if not already set. changes only by admin. (hard rule 10)
  } else {
    referralCode = await generateReferralCode(async (candidate) => {
      const { data } = await db.from("customers").select("id").eq("referral_code", candidate).maybeSingle();
      return !!data;
    });
    const { data: created, error } = await db
      .from("customers")
      .insert({
        restaurant_id: input.restaurantId,
        name: input.name,
        phone_e164: phone.e164,
        email,
        birthday_day: hasBirthday ? input.birthdayDay : null,
        birthday_month: hasBirthday ? input.birthdayMonth : null,
        birth_day: hasBirthday ? input.birthdayDay : null,
        birth_month: hasBirthday ? input.birthdayMonth : null,
        birthday_opt_in: hasBirthday,
        locale: input.locale,
        timezone: tz,
        phone_verified_at: now.toISOString(),
        referral_code: referralCode,
        last_activity_at: now.toISOString(),
      })
      .select("id")
      .maybeSingle();
    if (error || !created) return { ok: false, error: error?.message ?? "create_failed" };
    customerId = created.id;
  }

  // record consents (service required; marketing separate + optional; per channel)
  await recordConsents(db, customerId, input, now);

  // session binding
  if (input.sessionId) await db.from("sessions").update({ customer_id: customerId }).eq("id", input.sessionId);

  // referral registration (friend must be new)
  if (input.referralCode && cfg.referral_enabled) {
    await registerReferral(db, {
      restaurantId: input.restaurantId,
      referrerCode: input.referralCode,
      friendId: customerId,
      friendPhoneE164: phone.e164,
      friendEmail: email ?? "",
      friendIsNewCustomer,
      deviceFingerprint: input.deviceFingerprint ?? null,
      ipHash: input.ipHash ?? null,
    });
  }

  // ---- welcome gift ----
  const { data: customerVouchers } = await db.from("vouchers").select("*").eq("customer_id", customerId).eq("type", "welcome_gift");
  // also check any welcome gift tied to same phone/email via other customer rows is handled by uniqueness; check this customer
  const existingWelcome = hasExistingWelcomeGift(customerVouchers ?? [], { customerIds: [customerId] });

  const walletToken = signWalletLink(customerId, input.restaurantId, env().WALLET_LINK_SECRET);
  const walletUrl = `${env().NEXT_PUBLIC_APP_URL}/me?token=${walletToken}`;

  if (existingWelcome) {
    return { ok: true, customerId, voucher: existingWelcome, existing: !!existing, giftStatus: "existing", walletUrl };
  }
  if (welcomeGiftAlreadyConsumed(customerVouchers ?? [], customerId)) {
    return { ok: true, customerId, voucher: null, existing: !!existing, giftStatus: "already_consumed", walletUrl };
  }

  const voucher = await issueWelcomeGift(db, { restaurantId: input.restaurantId, customerId, restaurantName: restaurant.name, tz, validityDays: cfg.gift_validity_days, redeemableDelayDays: cfg.gift_redeemable_from_delay_days, requiresMainCourse: cfg.gift_requires_main_course, offerName: cfg.gift_offer_name, reminderDays: cfg.gift_reminder_days_after_issue, marketingConsent: input.marketingConsent, firstName: firstName(input.name), email: email ?? "", phoneE164: phone.e164, locale: input.locale, walletUrl, now, referralCode });
  return { ok: true, customerId, voucher, existing: !!existing, giftStatus: "issued", walletUrl };
}

async function issueWelcomeGift(
  db: SupabaseClient,
  o: { restaurantId: string; customerId: string; restaurantName: string; tz: string; validityDays: number; redeemableDelayDays: number; requiresMainCourse: boolean; offerName: string; reminderDays: number[]; marketingConsent: boolean; firstName: string; email: string; phoneE164: string; locale: string; walletUrl: string; now: Date; referralCode: string | null },
): Promise<Voucher | null> {
  const timing = welcomeGiftTiming(o.now, o.tz, o.validityDays, o.redeemableDelayDays);
  const code = await generateVoucherCode("welcome_gift", async (candidate) => {
    const { data } = await db.from("vouchers").select("id").eq("code", candidate).maybeSingle();
    return !!data;
  });

  const { data: voucher, error: insErr } = await db
    .from("vouchers")
    .insert({
      restaurant_id: o.restaurantId,
      customer_id: o.customerId,
      type: "welcome_gift",
      benefit_type: "free_item",
      benefit_value: 0,
      item_ref: null,
      code,
      status: timing.valid_from.getTime() <= o.now.getTime() ? "active" : "scheduled",
      valid_from: timing.valid_from.toISOString(),
      expires_at: timing.expires_at.toISOString(),
      rules: { requires_main_course: o.requiresMainCourse, applies_to: "all" },
      source_ref: "welcome",
    })
    .select("*")
    .maybeSingle();

  if (insErr && (insErr as { code?: string }).code === "23505") {
    const { data: raceWinner } = await db
      .from("vouchers")
      .select("*")
      .eq("customer_id", o.customerId)
      .eq("type", "welcome_gift")
      .in("status", ["scheduled", "active"])
      .maybeSingle();
    return (raceWinner as Voucher | null) ?? null;
  }

  if (!voucher) return null;

  await db.from("audit_log").insert({ restaurant_id: o.restaurantId, actor: "system", action: "voucher.create", entity: "vouchers", entity_id: voucher.id, diff: { type: "welcome_gift" } });
  await db.from("events").insert({ restaurant_id: o.restaurantId, name: "gift_issued", properties: {}, created_at: o.now.toISOString() });

  const validFromStr = formatLocalDate(timing.valid_from, o.tz);
  const validToStr = formatLocalDate(timing.expires_at, o.tz);

  // transactional gift-code delivery (no marketing consent needed; no promo content) — WhatsApp + email
  const locale = localeOf(o.locale);
  const waParams = [o.firstName, o.offerName, code, validFromStr, validToStr, o.walletUrl];
  await whatsappProvider().sendTemplate({ to: o.phoneE164, template_key: "gift_code_delivery", language: locale, category: "utility", params: waParams });
  await db.from("message_log").insert({ restaurant_id: o.restaurantId, customer_id: o.customerId, provider: whatsappProvider().name, template_key: "gift_code_delivery", category: "utility", status: "sent", cost_category: "utility", created_at: o.now.toISOString() });

  // email delivery of gift code (only if guest provided email)
  if (o.email) {
    const emailBody = renderTemplate("gift_code_delivery", locale, waParams);
    const { enqueueEmail, drainLocal } = await import("@/lib/jobs/emailQueue");
    await enqueueEmail(db, { restaurantId: o.restaurantId, to: o.email, subject: `${o.offerName} — your code ${code}`, html: `<p>${escapeHtml(emailBody)}</p>`, text: emailBody, idempotencyKey: `gift_email:${voucher.id}` });
    await drainLocal(db);
  }

  // marketing gift reminders at D+5/D+12 — only if marketing consent; guards re-applied at send time
  if (o.marketingConsent) {
    const schedules = giftReminderSchedules({
      voucherId: voucher.id,
      issuedAt: o.now,
      reminderDaysAfterIssue: o.reminderDays,
      expiresAt: timing.expires_at,
      validFrom: timing.valid_from,
      channel: "whatsapp",
      restaurantName: o.restaurantName,
      firstName: o.firstName,
      code,
      walletUrl: o.walletUrl,
    });
    for (const s of schedules) {
      await db.from("scheduled_messages").insert({
        restaurant_id: o.restaurantId,
        customer_id: o.customerId,
        template_key: s.template_key,
        params: { ...s.params, voucher_id: voucher.id },
        channel: s.channel,
        scheduled_for: s.scheduled_for.toISOString(),
        status: "scheduled",
        idempotency_key: s.idempotency_key,
        category: "marketing",
      });
    }
  }

  return voucher as Voucher;
}

async function recordConsents(db: SupabaseClient, customerId: string, input: ClaimInput, now: Date): Promise<void> {
  const rows: Array<Record<string, unknown>> = [];
  // service consent (required) — applies to service comms; channels for service
  for (const channel of ["whatsapp", "sms", "email"] as const) {
    rows.push({ customer_id: customerId, purpose: "service", channel, granted_at: now.toISOString(), revoked_at: null, source: input.source, policy_version: input.policyVersion, ip_hash: input.ipHash ?? null });
  }
  // marketing consent (optional, separate). Record explicit grant; marketing only on chosen channels (whatsapp + sms per checkbox copy).
  if (input.marketingConsent) {
    for (const channel of ["whatsapp", "sms"] as const) {
      rows.push({ customer_id: customerId, purpose: "marketing", channel, granted_at: now.toISOString(), revoked_at: null, source: input.source, policy_version: input.policyVersion, ip_hash: input.ipHash ?? null });
    }
  }
  await db.from("consents").insert(rows);
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}
function localeOf(l: string): "en" | "ar" | "fr" {
  return l === "ar" || l === "fr" ? l : "en";
}
function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}
