import { adminClient } from "@/lib/db/supabase";
import { verifyWalletLink } from "@/lib/domain/walletLink";
import { env } from "@/lib/env";
import { json, unauthorized, serverError } from "@/lib/http";
import { anonymizeCustomer } from "@/jobs/dataRetentionCleanup";

// Deletion request. Anonymizes related records; removes PII. (spec section 11 + 16)
export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? (await req.json().catch(() => ({})) as { token?: string }).token ?? "";
  const verified = verifyWalletLink(token, env().WALLET_LINK_SECRET);
  if (!verified.ok) return unauthorized(verified.reason);
  try {
    const db = adminClient();
    await anonymizeCustomer(db, verified.payload.customer_id);
    await db.from("events").insert({ restaurant_id: verified.payload.restaurant_id, name: "privacy_delete", properties: {}, created_at: new Date().toISOString() });
    return json({ ok: true });
  } catch {
    return serverError();
  }
}
