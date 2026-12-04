// Short-lived proof that a phone was OTP-verified. Claim requires this. (spec section 5.3)

import { createHmac, timingSafeEqual } from "node:crypto";

export function signVerifiedPhone(phoneE164: string, restaurantId: string, secret: string, ttlSeconds = 600, now = Date.now()): string {
  const payload = { phone_e164: phoneE164, restaurant_id: restaurantId, exp: Math.floor(now / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyVerifiedPhone(token: string, secret: string, now = Date.now()): { ok: true; phone_e164: string; restaurant_id: string } | { ok: false } {
  if (!token || !token.includes(".")) return { ok: false };
  const [body, sig] = token.split(".");
  const expected = createHmac("sha256", secret).update(body!).digest("base64url");
  const a = Buffer.from(sig!);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false };
  let payload: { phone_e164: string; restaurant_id: string; exp: number };
  try {
    payload = JSON.parse(Buffer.from(body!, "base64url").toString("utf8"));
  } catch {
    return { ok: false };
  }
  if (Math.floor(now / 1000) >= payload.exp) return { ok: false };
  return { ok: true, phone_e164: payload.phone_e164, restaurant_id: payload.restaurant_id };
}
