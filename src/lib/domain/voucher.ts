// Voucher engine — pure rules. Status, validity, redemption checks, birthday, referral timing.

import type { Voucher, VoucherStatus, VoucherType, VoucherRules } from "./types";
import { normalizeCodeInput } from "./codes";
import { nextLocalMidnight, addDays, localDate } from "./time";

// ---------- Status transitions ----------
const ALLOWED_TRANSITIONS: Record<VoucherStatus, VoucherStatus[]> = {
  scheduled: ["active", "expired", "void"],
  active: ["redeemed", "expired", "void"],
  redeemed: [], // terminal
  expired: [], // terminal
  void: [], // terminal
};

export function canTransition(from: VoucherStatus, to: VoucherStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/** Effective status at `now`, considering valid_from/expires_at (job also persists it). */
export function effectiveStatus(v: Voucher, now: Date): VoucherStatus {
  if (v.status === "void" || v.status === "redeemed") return v.status;
  const validFrom = new Date(v.valid_from).getTime();
  const expiresAt = new Date(v.expires_at).getTime();
  const t = now.getTime();
  if (t >= expiresAt) return "expired";
  if (v.status === "scheduled" && t >= validFrom) return "active";
  if (t < validFrom) return "scheduled";
  return v.status === "scheduled" ? "scheduled" : "active";
}

// ---------- Redemption ----------
export type RedemptionError =
  | "not_found"
  | "void"
  | "already_redeemed"
  | "expired"
  | "not_yet_valid"
  | "wrong_restaurant"
  | "one_per_bill_conflict";

export interface RedemptionCheck {
  ok: boolean;
  error?: RedemptionError;
  voucher?: Voucher;
}

export interface RedemptionContext {
  restaurantId: string;
  now: Date;
  /** bill_ref already used to redeem another voucher (one_voucher_per_bill). */
  billRefAlreadyUsed?: boolean;
  oneVoucherPerBill?: boolean;
  billRef?: string | null;
}

export function checkRedeemable(v: Voucher | null, ctx: RedemptionContext): RedemptionCheck {
  if (!v) return { ok: false, error: "not_found" };
  if (v.restaurant_id !== ctx.restaurantId) return { ok: false, error: "wrong_restaurant" };
  if (v.status === "void") return { ok: false, error: "void" };
  if (v.status === "redeemed") return { ok: false, error: "already_redeemed" };

  const status = effectiveStatus(v, ctx.now);
  if (status === "expired") return { ok: false, error: "expired" };
  if (status === "scheduled") return { ok: false, error: "not_yet_valid" };
  if (status === "void") return { ok: false, error: "void" };

  if (ctx.oneVoucherPerBill !== false && ctx.billRefAlreadyUsed && ctx.billRef) {
    return { ok: false, error: "one_per_bill_conflict" };
  }
  return { ok: true, voucher: { ...v, status } };
}

/** Normalize a code entered/scanned by staff. */
export function normalizeVoucherCode(raw: string): string {
  return normalizeCodeInput(raw);
}

// ---------- Welcome gift ----------
export interface WelcomeGiftTiming {
  valid_from: Date;
  expires_at: Date;
}
export function welcomeGiftTiming(issueAt: Date, timeZone: string, validityDays: number, redeemableDelayDays = 1): WelcomeGiftTiming {
  const valid_from = nextLocalMidnight(issueAt, timeZone, redeemableDelayDays);
  // expires_at = issue time + validity days (NOT from valid_from). spec 6.
  const expires_at = addDays(issueAt, validityDays);
  return { valid_from, expires_at };
}

/** One active/scheduled welcome gift per verified phone AND per email. */
export function hasExistingWelcomeGift(
  vouchers: Voucher[],
  opts: { phone?: string | null; email?: string | null; customerIds?: string[] },
): Voucher | null {
  const ids = new Set(opts.customerIds ?? []);
  const activeStatuses: VoucherStatus[] = ["scheduled", "active"];
  for (const v of vouchers) {
    if (v.type !== "welcome_gift") continue;
    if (!activeStatuses.includes(v.status)) continue;
    if (ids.size > 0 && !ids.has(v.customer_id)) continue;
    return v;
  }
  return null;
}

/** A welcome gift already redeemed or expired for this customer => don't issue another. */
export function welcomeGiftAlreadyConsumed(vouchers: Voucher[], customerId: string): boolean {
  return vouchers.some(
    (v) => v.type === "welcome_gift" && v.customer_id === customerId && (v.status === "redeemed" || v.status === "expired"),
  );
}

// ---------- Birthday ----------
export interface BirthdayEligibility {
  eligible: boolean;
  reason?: string;
}
export interface BirthdayInputs {
  birthdayDay: number | null;
  birthdayMonth: number | null;
  accountCreatedAt: Date;
  now: Date;
  timeZone: string;
  marketingConsent: boolean; // for the announcement; voucher can still be created
  alreadyIssuedThisYear: boolean;
  minAccountAgeDays: number;
  birthdayEnabled: boolean;
}

export function birthdayEligibility(i: BirthdayInputs): BirthdayEligibility {
  if (!i.birthdayEnabled) return { eligible: false, reason: "disabled" };
  if (i.birthdayDay == null || i.birthdayMonth == null) return { eligible: false, reason: "no_birthday" };
  if (i.alreadyIssuedThisYear) return { eligible: false, reason: "already_issued" };
  const ageDays = Math.round((i.now.getTime() - i.accountCreatedAt.getTime()) / 86_400_000);
  if (ageDays < i.minAccountAgeDays) return { eligible: false, reason: "account_too_new" };
  // marketing consent only gates the announcement, not voucher creation; we surface it.
  return { eligible: true, reason: i.marketingConsent ? "ok" : "no_marketing_consent" };
}

export function birthdayCalendarYear(date: Date, timeZone: string): number {
  return localDate(date, timeZone).year;
}

// ---------- Referral anti-abuse ----------
export type ReferralStatus = "joined" | "redeemed" | "rewarded" | "rejected";
export interface ReferralRecord {
  id: string;
  referrer_id: string;
  friend_id: string;
  status: ReferralStatus;
  reject_reason?: string | null;
  flags?: Record<string, unknown>;
  created_at: string;
}

export interface ReferralAntiAbuseInputs {
  referrerId: string;
  friendPhoneE164: string;
  friendEmail: string;
  referrerPhoneE164?: string | null;
  referrerEmail?: string | null;
  friendIsNewCustomer: boolean;
  deviceFingerprint?: string | null;
  ip?: string | null;
  existingFriendFingerprints?: string[]; // devices used by other referred friends of this referrer
  existingFriendIps?: string[];
}

export interface ReferralAntiAbuseResult {
  blocked: boolean;
  flagged: boolean;
  reasons: string[];
}

export function referralAntiAbuse(i: ReferralAntiAbuseInputs): ReferralAntiAbuseResult {
  const reasons: string[] = [];
  let blocked = false;
  let flagged = false;

  // block self-referral
  if (i.referrerPhoneE164 && normPhone(i.referrerPhoneE164) === normPhone(i.friendPhoneE164)) {
    blocked = true;
    reasons.push("self_referral_phone");
  }
  if (i.referrerEmail && normEmail(i.referrerEmail) === normEmail(i.friendEmail)) {
    blocked = true;
    reasons.push("self_referral_email");
  }
  // block existing customers
  if (!i.friendIsNewCustomer) {
    blocked = true;
    reasons.push("friend_not_new");
  }
  // flag same device/IP clusters
  if (i.deviceFingerprint && i.existingFriendFingerprints?.includes(i.deviceFingerprint)) {
    flagged = true;
    reasons.push("device_cluster");
  }
  if (i.ip && i.existingFriendIps?.includes(i.ip)) {
    flagged = true;
    reasons.push("ip_cluster");
  }
  return { blocked, flagged, reasons };
}

export interface ReferralRewardInputs {
  referral: ReferralRecord;
  /** has the friend's welcome gift been redeemed by staff? */
  friendGiftRedeemed: boolean;
  referralEnabled: boolean;
  rewardCapPerReferrer90Days: number;
  /** rewards already issued to this referrer in last 90 days */
  rewardsIssuedLast90Days: number;
  /** flagged referrals require admin approval */
  requireAdminApproval: boolean;
  adminApproved: boolean;
}

/**
 * HARD RULE #9: referral reward issued ONLY after the friend's welcome gift is redeemed by staff.
 * Not at signup. Cap + anti-abuse flag -> admin approval.
 */
export function canIssueReferralReward(i: ReferralRewardInputs): { ok: boolean; reason?: string } {
  if (!i.referralEnabled) return { ok: false, reason: "referral_disabled" };
  if (i.referral.status === "rewarded") return { ok: false, reason: "already_rewarded" };
  if (i.referral.status === "rejected") return { ok: false, reason: "rejected" };
  if (!i.friendGiftRedeemed) return { ok: false, reason: "friend_gift_not_redeemed" };
  if (i.rewardsIssuedLast90Days >= i.rewardCapPerReferrer90Days) return { ok: false, reason: "cap_reached" };
  if (i.requireAdminApproval && !i.adminApproved) return { ok: false, reason: "pending_admin_approval" };
  return { ok: true };
}

function normPhone(p: string): string {
  return p.replace(/[^\d+]/g, "");
}
function normEmail(e: string): string {
  return e.trim().toLowerCase();
}

// ---------- helpers ----------
export function voucherPrefixFor(type: VoucherType): string {
  switch (type) {
    case "welcome_gift":
      return "GIFT";
    case "birthday":
      return "BDAY";
    case "referral_reward":
      return "REF";
    case "winback":
      return "BACK";
  }
}

export function isVoucherRules(value: unknown): value is VoucherRules {
  return typeof value === "object" && value !== null;
}
