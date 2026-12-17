import type { SupabaseClient } from "@supabase/supabase-js";

export type AlertKind =
  | "escalation"
  | "low_feedback"
  | "budget_80"
  | "template_rejected"
  | "referral_pending"
  | "redemption_failure_spike";

export async function emitAlert(
  db: SupabaseClient,
  restaurantId: string,
  kind: AlertKind,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const { data: rule } = await db
      .from("alert_rules")
      .select("id,enabled")
      .eq("restaurant_id", restaurantId)
      .eq("kind", kind)
      .maybeSingle();

    if (rule && rule.enabled === false) return;

    await db.from("alert_events").insert({
      restaurant_id: restaurantId,
      rule_id: rule?.id ?? null,
      kind,
      payload,
      created_at: new Date().toISOString(),
    });
  } catch {
    /* alerts are best-effort and must never break caller */
  }
}
