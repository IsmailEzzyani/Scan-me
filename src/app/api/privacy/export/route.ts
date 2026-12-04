import { adminClient } from "@/lib/db/supabase";
import { verifyWalletLink } from "@/lib/domain/walletLink";
import { env } from "@/lib/env";
import { json, unauthorized, serverError } from "@/lib/http";

// Data export (access request). Only the caller's own data. (spec section 11 + 16)
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const verified = verifyWalletLink(token, env().WALLET_LINK_SECRET);
  if (!verified.ok) return unauthorized(verified.reason);
  try {
    const db = adminClient();
    const customerId = verified.payload.customer_id;
    const [customer, consents, vouchers, orders, feedback, referrals, messages] = await Promise.all([
      db.from("customers").select("*").eq("id", customerId).maybeSingle(),
      db.from("consents").select("*").eq("customer_id", customerId),
      db.from("vouchers").select("*").eq("customer_id", customerId),
      db.from("orders").select("*").eq("customer_id", customerId),
      db.from("feedback").select("*").eq("customer_id", customerId),
      db.from("referrals").select("*").or(`referrer_id.eq.${customerId},friend_id.eq.${customerId}`),
      db.from("message_log").select("template_key,category,status,created_at").eq("customer_id", customerId),
    ]);
    // strip nothing; it's the caller's own data. Never include other people's data.
    return json({
      customer: customer.data,
      consents: consents.data ?? [],
      vouchers: vouchers.data ?? [],
      orders: orders.data ?? [],
      feedback: feedback.data ?? [],
      referrals: referrals.data ?? [],
      messages: messages.data ?? [],
      exported_at: new Date().toISOString(),
    });
  } catch {
    return serverError();
  }
}
