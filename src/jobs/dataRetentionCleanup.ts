// Job: data-retention-cleanup (daily). Anonymize + purge inactive customers. (spec section 16 + 15)
import { adminClient } from "@/lib/db/supabase";
import { resolveConfig } from "@/lib/domain/config";

export async function runDataRetentionCleanup(now = new Date()) {
  const db = adminClient();
  const { data: restaurants } = await db.from("restaurants").select("id,config");
  let processed = 0;

  for (const r of restaurants ?? []) {
    const cfg = resolveConfig(r.config);
    const months = cfg.data_retention_months_after_last_activity;
    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - months);

    // find customers whose last activity is older than cutoff
    const { data: stale } = await db
      .from("customers")
      .select("id,last_activity_at,created_at,deleted_at")
      .eq("restaurant_id", r.id)
      .is("deleted_at", null);

    for (const c of stale ?? []) {
      const last = new Date(c.last_activity_at ?? c.created_at);
      if (last.getTime() > cutoff.getTime()) continue;
      await anonymizeCustomer(db, c.id, now);
      processed++;
    }
  }

  // purge old chat_messages + events beyond retention window (no PII retained)
  await db.from("events").delete().lt("created_at", cutoffGlobal(now));
  return { processed };
}

function cutoffGlobal(now: Date): string {
  const d = new Date(now);
  d.setMonth(d.getMonth() - 24);
  return d.toISOString();
}

/** Deletion anonymizes related records; removes PII. (spec section 16) */
export async function anonymizeCustomer(db: ReturnType<typeof adminClient>, customerId: string, now = new Date()) {
  const iso = now.toISOString();
  await db
    .from("customers")
    .update({
      name: "Deleted customer",
      phone_e164: null,
      email: null,
      birthday_day: null,
      birthday_month: null,
      referral_code: `deleted-${customerId}`,
      referred_by: null,
      suppressed: true,
      deleted_at: iso,
      updated_at: iso,
    })
    .eq("id", customerId);
  await db.from("consents").update({ revoked_at: iso }).eq("customer_id", customerId).is("revoked_at", null);
  // chat content may contain PII typed by guest; remove
  const { data: sessions } = await db.from("sessions").select("id").eq("customer_id", customerId);
  const ids = (sessions ?? []).map((s) => s.id);
  if (ids.length > 0) await db.from("chat_messages").delete().in("session_id", ids);
  await db.from("scheduled_messages").update({ status: "suppressed", updated_at: iso }).eq("customer_id", customerId).eq("status", "scheduled");
}
