// Staff-only redemption. Re-checks everything server-side. Audit logged. (spec section 6 + hard rules)

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Voucher } from "@/lib/domain/types";
import { checkRedeemable, normalizeVoucherCode, type RedemptionError } from "@/lib/domain/voucher";

export interface RedeemInput {
  restaurantId: string;
  code: string;
  redeemedBy: string; // staff user id
  billTotalMinor?: number | null;
  billRef?: string | null;
  sessionId?: string | null;
  oneVoucherPerBill?: boolean;
  now?: Date;
}

export type RedeemResult = { ok: true; voucher: Voucher } | { ok: false; error: RedemptionError; message_key: string };

const ERROR_MESSAGE_KEYS: Record<RedemptionError, string> = {
  not_found: "voucher.not_found",
  void: "voucher.void",
  already_redeemed: "voucher.already_redeemed",
  expired: "voucher.expired",
  not_yet_valid: "voucher.not_yet_valid",
  wrong_restaurant: "voucher.wrong_restaurant",
  one_per_bill_conflict: "voucher.one_per_bill_conflict",
};

export async function redeemVoucher(db: SupabaseClient, input: RedeemInput): Promise<RedeemResult> {
  const now = input.now ?? new Date();
  const code = normalizeVoucherCode(input.code);
  if (!code) return { ok: false, error: "not_found", message_key: ERROR_MESSAGE_KEYS.not_found };

  const { data } = await db.from("vouchers").select("*").eq("code", code).maybeSingle();
  const voucher = (data as Voucher | null) ?? null;

  // one voucher per bill: check session_id or bill_ref already used for another redeemed voucher
  let billRefAlreadyUsed = false;
  if (input.oneVoucherPerBill !== false && input.sessionId) {
    const { data: sessionClash } = await db
      .from("vouchers")
      .select("id")
      .eq("session_id", input.sessionId)
      .eq("status", "redeemed")
      .maybeSingle();
    if (sessionClash) billRefAlreadyUsed = true;
  }
  if (!billRefAlreadyUsed && input.oneVoucherPerBill !== false && input.billRef) {
    const { data: clash } = await db
      .from("vouchers")
      .select("id")
      .eq("restaurant_id", input.restaurantId)
      .eq("status", "redeemed")
      .eq("bill_ref", input.billRef)
      .maybeSingle();
    billRefAlreadyUsed = !!clash;
  }

  const check = checkRedeemable(voucher, {
    restaurantId: input.restaurantId,
    now,
    oneVoucherPerBill: input.oneVoucherPerBill !== false,
    billRefAlreadyUsed,
    billRef: input.billRef ?? input.sessionId ?? null,
  });
  if (!check.ok) {
    const error = check.error ?? "not_found";
    return { ok: false, error, message_key: ERROR_MESSAGE_KEYS[error] };
  }

  const redeemedAt = now.toISOString();
  const { data: updated, error: updErr } = await db
    .from("vouchers")
    .update({
      status: "redeemed",
      redeemed_at: redeemedAt,
      redeemed_by: input.redeemedBy,
      bill_total: input.billTotalMinor ?? null,
      bill_ref: input.billRef ?? null,
      session_id: input.sessionId ?? null,
      updated_at: redeemedAt,
    })
    .eq("id", voucher!.id)
    .eq("status", voucher!.status) // optimistic concurrency
    .select("*")
    .maybeSingle();
  if (updErr) {
    if ((updErr as { code?: string }).code === "23505") {
      return { ok: false, error: "one_per_bill_conflict", message_key: ERROR_MESSAGE_KEYS.one_per_bill_conflict };
    }
    return { ok: false, error: "not_found", message_key: ERROR_MESSAGE_KEYS.not_found };
  }
  if (!updated) return { ok: false, error: "already_redeemed", message_key: ERROR_MESSAGE_KEYS.already_redeemed };

  // audit
  await db.from("audit_log").insert({
    restaurant_id: input.restaurantId,
    actor: input.redeemedBy,
    action: "voucher.redeem",
    entity: "vouchers",
    entity_id: voucher!.id,
    diff: { bill_total: input.billTotalMinor ?? null, bill_ref: input.billRef ?? null },
  });
  await db.from("events").insert({ restaurant_id: input.restaurantId, name: "voucher_redeemed", properties: { type: voucher!.type }, created_at: redeemedAt });

  // HARD RULE #9: referral reward only after friend's welcome gift redeemed by staff.
  if (voucher!.type === "welcome_gift") {
    const { data: referral } = await db.from("referrals").select("id").eq("friend_id", voucher!.customer_id).maybeSingle();
    if (referral) {
      const { issueReferralReward } = await import("./referral");
      await issueReferralReward(db, (referral as { id: string }).id, now);
    }
    // gift_redeemed -> referral invite (+2h) to this guest. marketing; guards applied at send time.
    const { data: restaurant } = await db.from("restaurants").select("name,slug,config").eq("id", voucher!.restaurant_id).maybeSingle();
    const { data: customer } = await db.from("customers").select("name,referral_code").eq("id", voucher!.customer_id).maybeSingle();
    const cfg = (restaurant?.config ?? {}) as Record<string, unknown>;
    if (cfg.referral_enabled !== false && customer?.referral_code) {
      const referralUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/r/${(restaurant as { slug?: string })?.slug}/join/${customer.referral_code}`;
      const reward = `${Number(cfg.referral_reward_percent ?? 10)}% off`;
      const firstName = String(customer.name ?? "").split(/\s+/)[0] ?? "";
      await db.from("scheduled_messages").insert({
        restaurant_id: voucher!.restaurant_id,
        customer_id: voucher!.customer_id,
        template_key: "referral_invite",
        params: { restaurant: restaurant?.name ?? "", name: firstName, reward, referral_url: referralUrl, restaurant_name: restaurant?.name ?? "" },
        channel: "whatsapp",
        scheduled_for: new Date(now.getTime() + 2 * 3600_000).toISOString(),
        status: "scheduled",
        idempotency_key: `referral_invite:${voucher!.id}`,
        category: "marketing",
      });
    }
  }

  return { ok: true, voucher: updated as Voucher };
}
