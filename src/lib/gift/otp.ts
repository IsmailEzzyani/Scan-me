// OTP start + verify. Hashed codes, short-lived, attempt-limited, rate-limited, never logged. (spec section 5.3 + 16)

import type { SupabaseClient } from "@supabase/supabase-js";
import { generateOtp, hashOtp, verifyOtp, canResendOtp, type OtpRecord } from "@/lib/domain/otp";
import { normalizePhone } from "@/lib/domain/phone";
import { whatsappProvider, smsProvider, rateLimiter } from "@/lib/providers";
import { env } from "@/lib/env";
import { resolveConfig } from "@/lib/domain/config";
import { addMinutes } from "@/lib/domain/time";

export interface OtpStartResult {
  ok: boolean;
  error?: string;
  cooldownSeconds?: number;
}

export async function startOtp(
  db: SupabaseClient,
  opts: { restaurantId: string; phoneRaw: string; defaultCountry?: string; channel?: "whatsapp" | "sms"; sessionId?: string | null; ipHash?: string | null },
): Promise<OtpStartResult> {
  const phone = normalizePhone(opts.phoneRaw, (opts.defaultCountry ?? "US") as never);
  if (!phone) return { ok: false, error: "invalid_phone" };

  const { data: restaurant } = await db.from("restaurants").select("config").eq("id", opts.restaurantId).maybeSingle();
  const cfg = resolveConfig(restaurant?.config);
  const length = cfg.otp_length;
  const expiryMin = cfg.otp_expiry_minutes;
  const maxAttempts = cfg.otp_max_attempts;
  const cooldown = cfg.otp_resend_cooldown_seconds;

  // rate limits per phone + IP + session
  const rl = rateLimiter();
  const checks = await Promise.all([
    rl.limit(`otp:phone:${phone.e164}`, 5, 600),
    opts.ipHash ? rl.limit(`otp:ip:${opts.ipHash}`, 10, 600) : Promise.resolve({ success: true }),
    opts.sessionId ? rl.limit(`otp:session:${opts.sessionId}`, 5, 600) : Promise.resolve({ success: true }),
  ]);
  if (checks.some((c) => !c.success)) return { ok: false, error: "rate_limited" };

  // resend cooldown
  const { data: last } = await db.from("otp_requests").select("created_at").eq("phone_e164", phone.e164).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const lastSent = last ? new Date((last as { created_at: string }).created_at) : null;
  if (!canResendOtp(lastSent, cooldown)) return { ok: false, error: "cooldown", cooldownSeconds: cooldown };

  const code = generateOtp(length);
  const salt = generateOtp(8);
  const pepper = env().OTP_PEPPER;
  const codeHash = hashOtp(code, pepper, salt);
  const now = new Date();
  const expiresAt = addMinutes(now, expiryMin);

  await db.from("otp_requests").insert({
    restaurant_id: opts.restaurantId,
    phone_e164: phone.e164,
    code_hash: codeHash,
    salt,
    expires_at: expiresAt.toISOString(),
    attempts: 0,
    max_attempts: maxAttempts,
    consumed_at: null,
    created_at: now.toISOString(),
  });

  // send via WhatsApp authentication template; automatic SMS fallback if WhatsApp fails or user taps "Send by SMS"
  let sent = false;
  if (opts.channel !== "sms") {
    const r = await whatsappProvider().sendTemplate({ to: phone.e164, template_key: "otp_verify", language: "en", category: "authentication", params: [code] });
    sent = r.ok;
  }
  if (!sent || opts.channel === "sms") {
    const s = await smsProvider().send({ to: phone.e164, body: `Your verification code is ${code}.` });
    sent = s.ok || sent;
  }
  // NOTE: code intentionally NOT logged or returned. In mock mode inspect mock provider outbox.

  await db.from("events").insert({ restaurant_id: opts.restaurantId, name: "otp_sent", properties: {}, created_at: now.toISOString() }); // no PII
  return { ok: sent, cooldownSeconds: cooldown };
}

export async function verifyOtpCode(
  db: SupabaseClient,
  opts: { restaurantId: string; phoneRaw: string; defaultCountry?: string; code: string },
): Promise<{ ok: boolean; error?: string; verifiedToken?: string }> {
  const phone = normalizePhone(opts.phoneRaw, (opts.defaultCountry ?? "US") as never);
  if (!phone) return { ok: false, error: "invalid_phone" };

  const { data: rec } = await db.from("otp_requests").select("*").eq("restaurant_id", opts.restaurantId).eq("phone_e164", phone.e164).is("consumed_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const record = rec as OtpRecord | null;
  const pepper = env().OTP_PEPPER;
  const result = verifyOtp(record, opts.code, pepper, new Date());

  if (!result.ok) {
    // atomic server-side attempt increment on invalid (not on expired/consumed)
    if (result.reason === "invalid" && rec) {
      const id = (rec as { id: string }).id;
      const rpcRes = await db.rpc("increment_otp_attempts", { p_id: id });
      if (rpcRes.error) {
        await db.from("otp_requests").update({ attempts: ((rec as OtpRecord).attempts ?? 0) + 1 }).eq("id", id);
      }
    }
    return { ok: false, error: result.reason };
  }

  await db.from("otp_requests").update({ consumed_at: new Date().toISOString() }).eq("id", (rec as { id: string }).id);
  await db.from("events").insert({ restaurant_id: opts.restaurantId, name: "otp_verified", properties: {}, created_at: new Date().toISOString() });
  const { signVerifiedPhone } = await import("@/lib/domain/phoneVerification");
  const verifiedToken = signVerifiedPhone(phone.e164, opts.restaurantId, env().SESSION_SECRET);
  return { ok: true, verifiedToken };
}
