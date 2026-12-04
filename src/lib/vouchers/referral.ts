// Referral reward issuance. HARD RULE #9: only after friend's welcome gift redeemed by staff. (spec section 7)

import type { SupabaseClient } from "@supabase/supabase-js";
import { canIssueReferralReward, referralAntiAbuse, type ReferralRecord } from "@/lib/domain/voucher";
import { generateVoucherCode } from "@/lib/domain/codes";
import { addDays } from "@/lib/domain/time";
import { resolveConfig } from "@/lib/domain/config";

/** Called after a welcome-gift voucher is redeemed. Issues referrer reward if allowed. */
export async function issueReferralReward(db: SupabaseClient, referralId: string, now = new Date()): Promise<{ ok: boolean; reason?: string; voucherId?: string }> {
  const { data: referral } = await db.from("referrals").select("*").eq("id", referralId).maybeSingle();
  if (!referral) return { ok: false, reason: "no_referral" };
  const ref = referral as ReferralRecord & { restaurant_id: string };

  const { data: restaurant } = await db.from("restaurants").select("*").eq("id", ref.restaurant_id).maybeSingle();
  const cfg = resolveConfig(restaurant?.config);
  if (!cfg.referral_enabled) return { ok: false, reason: "referral_disabled" };

  // friend's welcome gift redeemed by staff?
  const { data: friendGift } = await db
    .from("vouchers")
    .select("status")
    .eq("customer_id", ref.friend_id)
    .eq("type", "welcome_gift")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const friendGiftRedeemed = (friendGift as { status?: string } | null)?.status === "redeemed";

  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  const { count } = await db.from("vouchers").select("id", { count: "exact", head: true }).eq("customer_id", ref.referrer_id).eq("type", "referral_reward").gte("created_at", since);
  const flags = (ref.flags ?? {}) as Record<string, unknown>;
  const requireAdminApproval = flags.pending_admin_approval === true || Object.keys(flags).length > 0;

  const check = canIssueReferralReward({
    referral: { id: ref.id, referrer_id: ref.referrer_id, friend_id: ref.friend_id, status: ref.status, reject_reason: ref.reject_reason, flags, created_at: ref.created_at },
    friendGiftRedeemed,
    referralEnabled: cfg.referral_enabled,
    rewardCapPerReferrer90Days: cfg.referral_reward_cap,
    rewardsIssuedLast90Days: count ?? 0,
    requireAdminApproval,
    adminApproved: flags.admin_approved === true,
  });
  if (!check.ok) return { ok: false, reason: check.reason };

  const code = await generateVoucherCode("referral_reward", async (candidate) => {
    const { data } = await db.from("vouchers").select("id").eq("code", candidate).maybeSingle();
    return !!data;
  });
  const validTo = addDays(now, cfg.referral_reward_valid_days);
  const { data: voucher } = await db
    .from("vouchers")
    .insert({
      restaurant_id: ref.restaurant_id,
      customer_id: ref.referrer_id,
      type: "referral_reward",
      benefit_type: "percent",
      benefit_value: cfg.referral_reward_percent,
      code,
      status: "active",
      valid_from: now.toISOString(),
      expires_at: validTo.toISOString(),
      rules: { applies_to: "all" },
      source_ref: `referral:${ref.id}`,
    })
    .select("id")
    .maybeSingle();

  await db.from("referrals").update({ status: "rewarded", updated_at: now.toISOString() }).eq("id", ref.id);
  await db.from("audit_log").insert({ restaurant_id: ref.restaurant_id, actor: "system", action: "voucher.create", entity: "vouchers", entity_id: voucher?.id ?? null, diff: { type: "referral_reward" } });
  await db.from("events").insert({ restaurant_id: ref.restaurant_id, name: "referral_reward_issued", properties: {}, created_at: now.toISOString() });

  // schedule referral_reward marketing message (guards applied at send time)
  if (voucher) {
    await db.from("scheduled_messages").insert({
      restaurant_id: ref.restaurant_id,
      customer_id: ref.referrer_id,
      template_key: "referral_reward",
      params: { code, until: validTo.toISOString(), voucher_id: voucher.id, benefit: `${cfg.referral_reward_percent}% off`, restaurant_name: restaurant?.name ?? "" },
      channel: "whatsapp",
      scheduled_for: now.toISOString(),
      status: "scheduled",
      idempotency_key: `referral_reward:${ref.id}`,
      category: "marketing",
    });
  }
  return { ok: true, voucherId: voucher?.id };
}

/** Admin approves a flagged referral, then issues reward. */
export async function adminApproveReferral(db: SupabaseClient, referralId: string, now = new Date()) {
  const { data: referral } = await db.from("referrals").select("flags").eq("id", referralId).maybeSingle();
  const flags = ((referral?.flags ?? {}) as Record<string, unknown>) ?? {};
  await db.from("referrals").update({ flags: { ...flags, pending_admin_approval: false, admin_approved: true }, updated_at: now.toISOString() }).eq("id", referralId);
  return issueReferralReward(db, referralId, now);
}

/** Register a referral at friend signup. Blocks self-referral + existing customers; flags device/IP clusters. */
export async function registerReferral(
  db: SupabaseClient,
  opts: { restaurantId: string; referrerCode: string; friendId: string; friendPhoneE164: string; friendEmail: string; friendIsNewCustomer: boolean; deviceFingerprint?: string | null; ipHash?: string | null },
): Promise<{ ok: boolean; reason?: string; referralId?: string }> {
  const { data: referrer } = await db.from("customers").select("*").eq("referral_code", opts.referrerCode).eq("restaurant_id", opts.restaurantId).maybeSingle();
  if (!referrer) return { ok: false, reason: "unknown_referrer" };
  if (referrer.id === opts.friendId) return { ok: false, reason: "self_referral" };

  const { data: priorFriends } = await db.from("referrals").select("flags").eq("referrer_id", referrer.id);
  const existingFingerprints = (priorFriends ?? []).map((r) => (r.flags as Record<string, unknown>)?.device_fingerprint).filter(Boolean) as string[];
  const existingIps = (priorFriends ?? []).map((r) => (r.flags as Record<string, unknown>)?.ip_hash).filter(Boolean) as string[];

  const aa = referralAntiAbuse({
    referrerId: referrer.id,
    friendPhoneE164: opts.friendPhoneE164,
    friendEmail: opts.friendEmail,
    referrerPhoneE164: referrer.phone_e164,
    referrerEmail: referrer.email,
    friendIsNewCustomer: opts.friendIsNewCustomer,
    deviceFingerprint: opts.deviceFingerprint ?? null,
    ip: opts.ipHash ?? null,
    existingFriendFingerprints: existingFingerprints,
    existingFriendIps: existingIps,
  });
  if (aa.blocked) return { ok: false, reason: aa.reasons.join(",") };

  const { data: ref } = await db
    .from("referrals")
    .insert({
      restaurant_id: opts.restaurantId,
      referrer_id: referrer.id,
      friend_id: opts.friendId,
      status: "joined",
      flags: aa.flagged ? { pending_admin_approval: true, reasons: aa.reasons, device_fingerprint: opts.deviceFingerprint ?? null, ip_hash: opts.ipHash ?? null } : { device_fingerprint: opts.deviceFingerprint ?? null, ip_hash: opts.ipHash ?? null },
    })
    .select("id")
    .maybeSingle();

  await db.from("customers").update({ referred_by: referrer.id }).eq("id", opts.friendId);
  await db.from("events").insert({ restaurant_id: opts.restaurantId, name: "referral_friend_joined", properties: {}, created_at: new Date().toISOString() });
  return { ok: true, referralId: ref?.id };
}
