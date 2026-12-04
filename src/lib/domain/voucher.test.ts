import { describe, it, expect } from "vitest";
import type { Voucher } from "./types";
import { canTransition, effectiveStatus, checkRedeemable, welcomeGiftTiming, hasExistingWelcomeGift, welcomeGiftAlreadyConsumed, birthdayEligibility, referralAntiAbuse, canIssueReferralReward, type ReferralRecord } from "./voucher";

const NOW = new Date("2026-06-15T12:00:00Z");

function voucher(over: Partial<Voucher> = {}): Voucher {
  return {
    id: "v1", restaurant_id: "r1", customer_id: "c1", type: "welcome_gift", benefit_type: "free_item", benefit_value: 0,
    item_ref: null, code: "GIFT-AAAA-BBB", status: "active", valid_from: "2026-06-14T00:00:00Z", expires_at: "2026-06-30T12:00:00Z",
    rules: {}, source_ref: null, redeemed_at: null, redeemed_by: null, bill_ref: null, bill_total: null,
    created_at: "2026-06-13T12:00:00Z", updated_at: "2026-06-13T12:00:00Z", ...over,
  };
}

describe("status transitions", () => {
  it("scheduled -> active -> redeemed; terminal states locked", () => {
    expect(canTransition("scheduled", "active")).toBe(true);
    expect(canTransition("active", "redeemed")).toBe(true);
    expect(canTransition("scheduled", "redeemed")).toBe(false);
    expect(canTransition("redeemed", "active")).toBe(false);
    expect(canTransition("expired", "active")).toBe(false);
    expect(canTransition("void", "active")).toBe(false);
  });
});

describe("effectiveStatus", () => {
  it("scheduled before valid_from", () => expect(effectiveStatus(voucher({ status: "scheduled", valid_from: "2026-06-20T00:00:00Z" }), NOW)).toBe("scheduled"));
  it("active within window", () => expect(effectiveStatus(voucher(), NOW)).toBe("active"));
  it("expired after expires_at", () => expect(effectiveStatus(voucher({ expires_at: "2026-06-10T00:00:00Z" }), NOW)).toBe("expired"));
  it("scheduled activates at valid_from", () => expect(effectiveStatus(voucher({ status: "scheduled", valid_from: NOW.toISOString() }), NOW)).toBe("active"));
  it("redeemed/void terminal", () => { expect(effectiveStatus(voucher({ status: "redeemed" }), NOW)).toBe("redeemed"); expect(effectiveStatus(voucher({ status: "void" }), NOW)).toBe("void"); });
});

describe("redemption checks", () => {
  const ctx = { restaurantId: "r1", now: NOW };
  it("ok when active", () => expect(checkRedeemable(voucher(), ctx).ok).toBe(true));
  it("not_found", () => expect(checkRedeemable(null, ctx).error).toBe("not_found"));
  it("wrong_restaurant", () => expect(checkRedeemable(voucher({ restaurant_id: "rX" }), ctx).error).toBe("wrong_restaurant"));
  it("void", () => expect(checkRedeemable(voucher({ status: "void" }), ctx).error).toBe("void"));
  it("already_redeemed", () => expect(checkRedeemable(voucher({ status: "redeemed" }), ctx).error).toBe("already_redeemed"));
  it("expired", () => expect(checkRedeemable(voucher({ expires_at: "2026-06-10T00:00:00Z" }), ctx).error).toBe("expired"));
  it("not_yet_valid", () => expect(checkRedeemable(voucher({ status: "scheduled", valid_from: "2026-06-20T00:00:00Z" }), ctx).error).toBe("not_yet_valid"));
  it("one_per_bill_conflict", () => expect(checkRedeemable(voucher(), { ...ctx, billRef: "B1", billRefAlreadyUsed: true }).error).toBe("one_per_bill_conflict"));
  it("one_per_bill disabled allows", () => expect(checkRedeemable(voucher(), { ...ctx, billRef: "B1", billRefAlreadyUsed: true, oneVoucherPerBill: false }).ok).toBe(true));
});

describe("welcome gift timing", () => {
  it("valid_from next day 00:00 restaurant time; expires issue + validity_days", () => {
    const issue = new Date("2026-06-15T10:00:00Z");
    const { valid_from, expires_at } = welcomeGiftTiming(issue, "UTC", 15, 1);
    expect(valid_from.toISOString()).toBe("2026-06-16T00:00:00.000Z");
    expect(expires_at.toISOString()).toBe("2026-06-30T10:00:00.000Z"); // issue + 15 days
  });

  it("respects restaurant timezone for next-day midnight", () => {
    // 2026-06-15 23:30 in New York (EDT, UTC-4) -> next local day 00:00 EDT = 2026-06-16T04:00:00Z
    const issue = new Date("2026-06-16T03:30:00Z");
    const { valid_from } = welcomeGiftTiming(issue, "America/New_York", 15, 1);
    expect(valid_from.toISOString()).toBe("2026-06-16T04:00:00.000Z");
  });
});

describe("one active/scheduled welcome gift per phone+email", () => {
  it("finds existing active/scheduled", () => {
    expect(hasExistingWelcomeGift([voucher({ status: "scheduled" })], { customerIds: ["c1"] })?.id).toBe("v1");
    expect(hasExistingWelcomeGift([voucher({ status: "redeemed" })], { customerIds: ["c1"] })).toBeNull();
    expect(hasExistingWelcomeGift([voucher({ status: "active" })], { customerIds: ["other"] })).toBeNull();
  });
  it("welcomeGiftAlreadyConsumed", () => {
    expect(welcomeGiftAlreadyConsumed([voucher({ status: "expired" })], "c1")).toBe(true);
    expect(welcomeGiftAlreadyConsumed([voucher({ status: "active" })], "c1")).toBe(false);
  });
});

describe("birthday eligibility", () => {
  const base = { birthdayDay: 20, birthdayMonth: 6, timeZone: "UTC", birthdayEnabled: true, minAccountAgeDays: 14, alreadyIssuedThisYear: false, marketingConsent: true, now: NOW };
  it("eligible when account old enough + not already issued", () => expect(birthdayEligibility({ ...base, accountCreatedAt: new Date("2026-01-01") }).eligible).toBe(true));
  it("blocked when account too new", () => expect(birthdayEligibility({ ...base, accountCreatedAt: new Date("2026-06-10") }).eligible).toBe(false));
  it("blocked when already issued this year", () => expect(birthdayEligibility({ ...base, accountCreatedAt: new Date("2026-01-01"), alreadyIssuedThisYear: true }).eligible).toBe(false));
  it("blocked when no birthday", () => expect(birthdayEligibility({ ...base, birthdayDay: null, birthdayMonth: null, accountCreatedAt: new Date("2026-01-01") }).eligible).toBe(false));
  it("no marketing consent -> still eligible but flagged for announcement only", () => {
    const r = birthdayEligibility({ ...base, accountCreatedAt: new Date("2026-01-01"), marketingConsent: false });
    expect(r.eligible).toBe(true);
    expect(r.reason).toBe("no_marketing_consent");
  });
  it("disabled", () => expect(birthdayEligibility({ ...base, birthdayEnabled: false, accountCreatedAt: new Date("2026-01-01") }).eligible).toBe(false));
});

describe("referral anti-abuse", () => {
  const base = { referrerId: "ref", friendPhoneE164: "+15550001111", friendEmail: "friend@example.com", friendIsNewCustomer: true, referrerPhoneE164: "+15559998888", referrerEmail: "ref@example.com" };
  it("blocks self-referral by phone", () => expect(referralAntiAbuse({ ...base, friendPhoneE164: "+1 555 999 8888" }).blocked).toBe(true));
  it("blocks self-referral by email", () => expect(referralAntiAbuse({ ...base, friendEmail: "REF@example.com" }).blocked).toBe(true));
  it("blocks existing customer", () => expect(referralAntiAbuse({ ...base, friendIsNewCustomer: false }).blocked).toBe(true));
  it("flags device cluster (not block)", () => { const r = referralAntiAbuse({ ...base, deviceFingerprint: "d1", existingFriendFingerprints: ["d1"] }); expect(r.flagged).toBe(true); expect(r.blocked).toBe(false); });
  it("flags IP cluster", () => { const r = referralAntiAbuse({ ...base, ip: "1.2.3.4", existingFriendIps: ["1.2.3.4"] }); expect(r.flagged).toBe(true); });
  it("clean referral passes", () => expect(referralAntiAbuse(base).blocked).toBe(false));
});

describe("referral reward timing (hard rule 9)", () => {
  const referral: ReferralRecord = { id: "x", referrer_id: "ref", friend_id: "f", status: "redeemed", created_at: NOW.toISOString() };
  const base = { referral, friendGiftRedeemed: true, referralEnabled: true, rewardCapPerReferrer90Days: 5, rewardsIssuedLast90Days: 0, requireAdminApproval: false, adminApproved: false };
  it("NOT issued before friend gift redeemed", () => expect(canIssueReferralReward({ ...base, friendGiftRedeemed: false }).ok).toBe(false));
  it("issued only after friend gift redeemed", () => expect(canIssueReferralReward(base).ok).toBe(true));
  it("not at signup", () => expect(canIssueReferralReward({ ...base, referral: { ...referral, status: "joined" }, friendGiftRedeemed: false }).ok).toBe(false));
  it("cap per referrer per 90 days", () => expect(canIssueReferralReward({ ...base, rewardsIssuedLast90Days: 5 }).ok).toBe(false));
  it("already rewarded", () => expect(canIssueReferralReward({ ...base, referral: { ...referral, status: "rewarded" } }).ok).toBe(false));
  it("flagged -> admin approval required", () => expect(canIssueReferralReward({ ...base, requireAdminApproval: true }).ok).toBe(false));
  it("flagged + admin approved -> ok", () => expect(canIssueReferralReward({ ...base, requireAdminApproval: true, adminApproved: true }).ok).toBe(true));
  it("referral disabled", () => expect(canIssueReferralReward({ ...base, referralEnabled: false }).ok).toBe(false));
});
