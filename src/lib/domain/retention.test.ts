import { describe, it, expect } from "vitest";
import { giftReminderSchedules, shouldCancelGiftReminder, feedbackSchedule, giftRedeemedSchedules } from "./retention";

const NOW = new Date("2026-06-15T12:00:00Z");

describe("retention scheduling (spec section 8)", () => {
  it("gift reminders D+5 + D+12; skip after expiry", () => {
    const out = giftReminderSchedules({ voucherId: "v", issuedAt: NOW, reminderDaysAfterIssue: [5, 12], expiresAt: new Date(NOW.getTime() + 15 * 86400000), validFrom: NOW, channel: "whatsapp", restaurantName: "Casa", firstName: "Sam", code: "GIFT-AAAA-BBB", walletUrl: "w" });
    expect(out.length).toBe(2);
    expect(out[0]!.template_key).toBe("gift_reminder_1");
    expect(out[1]!.template_key).toBe("gift_reminder_2");
    expect(out[0]!.idempotency_key).toContain("gift_reminder");
    expect(out.every((s) => s.category === "marketing")).toBe(true);
  });
  it("reminder past expiry not scheduled", () => { const out = giftReminderSchedules({ voucherId: "v", issuedAt: NOW, reminderDaysAfterIssue: [5, 12], expiresAt: new Date(NOW.getTime() + 7 * 86400000), validFrom: NOW, channel: "whatsapp", restaurantName: "C", firstName: "S", code: "x", walletUrl: "w" }); expect(out.length).toBe(1); });
  it("cancel reminder when redeemed/expired/void", () => { expect(shouldCancelGiftReminder("redeemed")).toBe(true); expect(shouldCancelGiftReminder("expired")).toBe(true); expect(shouldCancelGiftReminder("void")).toBe(true); expect(shouldCancelGiftReminder("active")).toBe(false); });

  it("feedback after delay; skip if already given", () => {
    expect(feedbackSchedule({ orderId: "o", submittedAt: NOW, delayMinutes: 45, alreadyGiven: false, feedbackUrl: "u", channel: "whatsapp", restaurantName: "C", firstName: "S" })!.scheduled_for.toISOString()).toBe(new Date(NOW.getTime() + 45 * 60000).toISOString());
    expect(feedbackSchedule({ orderId: "o", submittedAt: NOW, delayMinutes: 45, alreadyGiven: true, feedbackUrl: "u", channel: "whatsapp", restaurantName: "C", firstName: "S" })).toBeNull();
  });

  it("gift_redeemed -> referral invite +2h (marketing)", () => { const out = giftRedeemedSchedules({ voucherId: "v", redeemedAt: NOW, referralInvite: true, restaurantName: "C", referralUrl: "r", channel: "whatsapp" }); expect(out[0]!.scheduled_for.toISOString()).toBe(new Date(NOW.getTime() + 2 * 3600_000).toISOString()); expect(out[0]!.template_key).toBe("referral_invite"); });
});
