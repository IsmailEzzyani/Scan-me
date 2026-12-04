import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { verifyWalletLink } from "@/lib/domain/walletLink";
import { env } from "@/lib/env";
import { json, unauthorized, badRequest, zodError, serverError } from "@/lib/http";
import { analytics } from "@/lib/providers";

const Body = z.object({ token: z.string().min(1), optOut: z.boolean() });

// My Wallet marketing opt-out toggle. Honor opt-outs immediately. (spec section 8 + 11)
export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }
  const verified = verifyWalletLink(body.token, env().WALLET_LINK_SECRET);
  if (!verified.ok) return unauthorized(verified.reason);
  try {
    const db = adminClient();
    const customerId = verified.payload.customer_id;
    const now = new Date().toISOString();
    if (body.optOut) {
      // revoke all marketing consents immediately; keep service consent
      await db.from("consents").update({ revoked_at: now }).eq("customer_id", customerId).eq("purpose", "marketing").is("revoked_at", null);
      await db.from("customers").update({ suppressed: true, updated_at: now }).eq("id", customerId);
      // cancel pending marketing
      await db.from("scheduled_messages").update({ status: "suppressed", updated_at: now }).eq("customer_id", customerId).eq("category", "marketing").eq("status", "scheduled");
      await db.from("events").insert({ restaurant_id: verified.payload.restaurant_id, name: "opt_out", properties: {}, created_at: now });
      void analytics().capture("opt_out", {}, customerId);
    } else {
      // re-grant marketing on whatsapp+sms
      await db.from("consents").insert([
        { customer_id: customerId, purpose: "marketing", channel: "whatsapp", granted_at: now, revoked_at: null, source: "wallet_toggle", policy_version: "1.0" },
        { customer_id: customerId, purpose: "marketing", channel: "sms", granted_at: now, revoked_at: null, source: "wallet_toggle", policy_version: "1.0" },
      ]);
      await db.from("customers").update({ suppressed: false, updated_at: now }).eq("id", customerId);
    }
    return json({ ok: true });
  } catch {
    return serverError();
  }
}
