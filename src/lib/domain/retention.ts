// Retention engine scheduling (pure). Worker applies these to `scheduled_messages`. (spec section 8)

import type { AppConfig } from "./config";
import { addDays, addMinutes, localMidnightOffset, nextBirthday, type Birthday } from "./time";

export interface ScheduleItem {
  template_key: string;
  channel: "whatsapp" | "sms" | "email";
  scheduled_for: Date;
  idempotency_key: string;
  params: Record<string, unknown>;
  category: "marketing" | "utility";
}

export function giftReminderSchedules(opts: {
  voucherId: string;
  issuedAt: Date;
  reminderDaysAfterIssue: number[];
  expiresAt: Date;
  validFrom: Date;
  channel: "whatsapp" | "sms";
  restaurantName: string;
  firstName: string;
  code: string;
  walletUrl: string;
}): ScheduleItem[] {
  const out: ScheduleItem[] = [];
  // reminder 1 + 2 templates; skip any reminder scheduled after expiry.
  for (let idx = 0; idx < opts.reminderDaysAfterIssue.length; idx++) {
    const days = opts.reminderDaysAfterIssue[idx]!;
    const when = addDays(opts.issuedAt, days);
    if (when.getTime() >= opts.expiresAt.getTime()) continue;
    const template_key = idx === 0 ? "gift_reminder_1" : "gift_reminder_2";
    out.push({
      template_key,
      channel: opts.channel,
      scheduled_for: when,
      idempotency_key: `gift_reminder:${opts.voucherId}:${days}`,
      category: "marketing",
      params:
        idx === 0
          ? { name: opts.firstName, restaurant: opts.restaurantName, until: opts.expiresAt.toISOString(), code: opts.code, wallet_url: opts.walletUrl }
          : { name: opts.firstName, days_left: daysLeft(opts.expiresAt, when), restaurant: opts.restaurantName, code: opts.code, wallet_url: opts.walletUrl },
    });
  }
  return out;
}

function daysLeft(expiresAt: Date, from: Date): number {
  return Math.max(0, Math.ceil((expiresAt.getTime() - from.getTime()) / 86_400_000));
}

/** Cancel pending gift reminders when a gift is redeemed or expired. */
export function shouldCancelGiftReminder(voucherStatus: string): boolean {
  return voucherStatus === "redeemed" || voucherStatus === "expired" || voucherStatus === "void";
}

export function giftRedeemedSchedules(opts: { voucherId: string; redeemedAt: Date; referralInvite: boolean; restaurantName: string; referralUrl: string; channel: "whatsapp" | "sms" }): ScheduleItem[] {
  const out: ScheduleItem[] = [];
  // (we don't schedule a marketing thank-you template in the listed set; referral invite is marketing)
  if (opts.referralInvite) {
    out.push({
      template_key: "referral_invite",
      channel: opts.channel,
      scheduled_for: addMinutes(opts.redeemedAt, 120),
      idempotency_key: `referral_invite:${opts.voucherId}`,
      category: "marketing",
      params: { restaurant: opts.restaurantName, referral_url: opts.referralUrl },
    });
  }
  return out;
}

export function feedbackSchedule(opts: { orderId: string; submittedAt: Date; delayMinutes: number; alreadyGiven: boolean; feedbackUrl: string; channel: "whatsapp" | "sms"; restaurantName: string; firstName: string }): ScheduleItem | null {
  if (opts.alreadyGiven) return null;
  return {
    template_key: "feedback_request",
    channel: opts.channel,
    scheduled_for: addMinutes(opts.submittedAt, opts.delayMinutes),
    idempotency_key: `feedback_request:${opts.orderId}`,
    category: "marketing",
    params: { restaurant: opts.restaurantName, name: opts.firstName, url: opts.feedbackUrl },
  };
}

export interface BirthdayScheduleInputs {
  voucherId: string;
  birthday: Birthday;
  birthdayStart: Date; // local midnight start of birthday (UTC instant)
  validDays: number;
  restaurantName: string;
  firstName: string;
  benefitText: string;
  code: string;
  channel: "whatsapp" | "sms";
  /** send message at 09:00 local on issuance day */
  messageAt: Date;
}
export function birthdaySchedule(i: BirthdayScheduleInputs): ScheduleItem {
  return {
    template_key: "birthday_offer",
    channel: i.channel,
    scheduled_for: i.messageAt,
    idempotency_key: `birthday_offer:${i.voucherId}`,
    category: "marketing",
    params: {
      name: i.firstName,
      benefit: i.benefitText,
      restaurant: i.restaurantName,
      from: i.birthdayStart.toISOString(),
      to: addDays(i.birthdayStart, i.validDays).toISOString(),
      code: i.code,
    },
  };
}

/** Compute birthday issuance instant: birthday_lead_days before birthday, at 09:00 local. */
export function birthdayIssuanceAt(birthday: Birthday, now: Date, timeZone: string, leadDays: number): { birthdayStart: Date; issuanceAt: Date } {
  const bday = nextBirthday(birthday, now, timeZone);
  const issuanceAt = localMidnightOffset(bday, timeZone, -leadDays);
  // issuance message at 09:00 local on issuance day
  const issuanceDate = new Date(issuanceAt.getTime());
  return { birthdayStart: bday, issuanceAt: issuanceDate };
}

export function referralRewardSchedule(opts: { referralId: string; rewardedAt: Date; restaurantName: string; referrerFirstName: string; benefitText: string; until: Date; code: string; channel: "whatsapp" | "sms" }): ScheduleItem {
  return {
    template_key: "referral_reward",
    channel: opts.channel,
    scheduled_for: opts.rewardedAt,
    idempotency_key: `referral_reward:${opts.referralId}`,
    category: "marketing",
    params: { restaurant: opts.restaurantName, name: opts.referrerFirstName, benefit: opts.benefitText, until: opts.until.toISOString(), code: opts.code },
  };
}

export function winbackSchedule(opts: { customerId: string; lastActivityAt: Date; afterDaysMin: number; afterDaysMax: number; now: Date; channel: "whatsapp" | "sms" }): ScheduleItem | null {
  const daysSince = (opts.now.getTime() - opts.lastActivityAt.getTime()) / 86_400_000;
  if (daysSince < opts.afterDaysMin || daysSince > opts.afterDaysMax) return null;
  return {
    template_key: "winback",
    channel: opts.channel,
    scheduled_for: opts.now,
    idempotency_key: `winback:${opts.customerId}:${Math.floor(daysSince)}`,
    category: "marketing",
    params: {},
  };
}

export type AppConfigLike = Pick<AppConfig, "gift_reminder_days_after_issue" | "feedback_message_delay_minutes" | "birthday_lead_days" | "birthday_valid_days" | "referral_reward_valid_days" | "winback_after_days">;
