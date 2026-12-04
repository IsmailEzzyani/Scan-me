// Signed, expiring magic link for My Wallet (/me). No password. Renew via OTP when expired. (spec section 11)

import { createHmac, timingSafeEqual } from "node:crypto";

export interface WalletTokenPayload {
  customer_id: string;
  restaurant_id: string;
  exp: number; // epoch seconds
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString("base64url");
}

export function signWalletLink(customerId: string, restaurantId: string, secret: string, ttlSeconds = 60 * 60 * 24 * 30, now = Date.now()): string {
  const payload: WalletTokenPayload = { customer_id: customerId, restaurant_id: restaurantId, exp: Math.floor(now / 1000) + ttlSeconds };
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export type WalletVerify = { ok: true; payload: WalletTokenPayload } | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

export function verifyWalletLink(token: string, secret: string, now = Date.now()): WalletVerify {
  if (!token || !token.includes(".")) return { ok: false, reason: "malformed" };
  const [body, sig] = token.split(".");
  if (!body || !sig) return { ok: false, reason: "malformed" };
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "bad_signature" };
  let payload: WalletTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as WalletTokenPayload;
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (Math.floor(now / 1000) >= payload.exp) return { ok: false, reason: "expired" };
  return { ok: true, payload };
}
