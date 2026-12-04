// Job: expire-vouchers (hourly) + activate scheduled (daily). (spec section 6 + 15)
import { adminClient } from "@/lib/db/supabase";

export async function runExpireVouchers(now = new Date()) {
  const db = adminClient();
  const iso = now.toISOString();
  const { data: expired } = await db
    .from("vouchers")
    .update({ status: "expired", updated_at: iso })
    .in("status", ["scheduled", "active"])
    .lt("expires_at", iso)
    .select("id");
  await db.from("audit_log").insert(
    (expired ?? []).map((v) => ({ actor: "system", action: "voucher.expire", entity: "vouchers", entity_id: v.id, diff: {} })),
  );
  return { expired: expired?.length ?? 0 };
}

export async function runActivateScheduledVouchers(now = new Date()) {
  const db = adminClient();
  const iso = now.toISOString();
  const { data: activated } = await db
    .from("vouchers")
    .update({ status: "active", updated_at: iso })
    .eq("status", "scheduled")
    .lte("valid_from", iso)
    .gt("expires_at", iso)
    .select("id");
  return { activated: activated?.length ?? 0 };
}
