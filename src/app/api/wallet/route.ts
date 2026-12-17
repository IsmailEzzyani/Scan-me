import { adminClient } from "@/lib/db/supabase";
import { verifyWalletLink, signWalletLink, isWalletTokenCurrent } from "@/lib/domain/walletLink";
import { env } from "@/lib/env";
import { json, unauthorized, serverError, notFound } from "@/lib/http";
import { analytics } from "@/lib/providers";
import type { Voucher } from "@/lib/domain/types";

// GET /api/wallet?token=... -> customer's own data only. Signed expiring magic link. (spec section 11 + 16)
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const verified = verifyWalletLink(token, env().WALLET_LINK_SECRET);
  if (!verified.ok) return unauthorized(verified.reason); // expired -> renew via OTP in UI
  try {
    const db = adminClient();
    const { customer_id, restaurant_id } = verified.payload;
    const { data: customer } = await db.from("customers").select("id,restaurant_id,name,locale,referral_code,wallet_token_version,deleted_at").eq("id", customer_id).maybeSingle();
    if (!customer) return notFound();
    if (!isWalletTokenCurrent(verified.payload, customer as never)) return unauthorized("revoked");
    const { data: vouchers } = await db.from("vouchers").select("*").eq("customer_id", customer_id).in("status", ["scheduled", "active"]).order("expires_at", { ascending: true });
    const { data: restaurant } = await db.from("restaurants").select("name,slug").eq("id", restaurant_id).maybeSingle();
    const { data: consents } = await db.from("consents").select("purpose,channel,granted_at,revoked_at").eq("customer_id", customer_id);

    await db.from("events").insert({ restaurant_id, name: "wallet_opened", properties: {}, created_at: new Date().toISOString() });
    void analytics().capture("wallet_opened", {}, customer_id);

    const marketingConsent = (consents ?? []).some((c) => c.purpose === "marketing" && !c.revoked_at && c.granted_at);
    const referralUrl = restaurant ? `${env().NEXT_PUBLIC_APP_URL}/r/${(restaurant as { slug?: string }).slug}/join/${(customer as { referral_code?: string }).referral_code}` : null;

    return json({
      customer: { name: customer.name, locale: customer.locale },
      restaurant: restaurant ? { name: (restaurant as { name?: string }).name } : null,
      vouchers: (vouchers as Voucher[]) ?? [],
      referral: { code: customer.referral_code, url: referralUrl },
      marketingConsent,
      // renew link endpoint
      renewPath: `/api/wallet/renew?token=${encodeURIComponent(token)}`,
    });
  } catch {
    return serverError();
  }
}

// issue a fresh token (e.g. after OTP renew) — kept simple; server re-signs for same customer
export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const verified = verifyWalletLink(token, env().WALLET_LINK_SECRET);
  if (!verified.ok) return unauthorized(verified.reason);
  const fresh = signWalletLink(verified.payload.customer_id, verified.payload.restaurant_id, env().WALLET_LINK_SECRET);
  return json({ token: fresh, url: `/me?token=${fresh}` });
}
