// Retention engine send guards. EVERY marketing message checked at send time. (spec section 8 + hard rule #2)

import type { Consent, MessageCategory, MessageChannel } from "./types";
import { isWithinQuietHours, nextQuietHoursWindow } from "./time";

export type SendDecision =
  | { action: "send"; channel: MessageChannel }
  | { action: "reschedule"; rescheduled_for: Date; reason: string }
  | { action: "hold"; reason: string }
  | { action: "suppress"; reason: string };

export interface SendGuardInputs {
  category: MessageCategory;
  preferredChannel: MessageChannel; // whatsapp first
  consents: Consent[];
  customerSuppressed: boolean; // unsubscribed / repeated failures / not on WhatsApp & SMS disabled
  marketingConsentChannel: MessageChannel; // channel we need consent for
  now: Date;
  timeZone: string;
  quietHours?: { start: string; end: string };
  // frequency cap: count of marketing messages sent to this customer in trailing 30 days
  marketingSentLast30Days: number;
  maxMarketingPer30Days: number;
  // monthly budget
  monthlyMarketingBudget: number; // 0 = unset
  marketingSentThisMonth: number;
  /** can fall back to SMS if WhatsApp not on / delivery fails */
  smsFallbackEnabled: boolean;
  numberOnWhatsApp?: boolean;
}

export const TRANSACTIONAL_CATEGORIES: MessageCategory[] = ["authentication", "utility"];

// inbound opt-out keywords (multilingual). spec section 8.
export const OPT_OUT_KEYWORDS = ["STOP", "UNSUBSCRIBE", "ARRET", "ARRÊT", "إيقاف", "إلغاء الاشتراك"] as const;

export function isOptOutKeyword(text: string): boolean {
  const norm = text.trim().toUpperCase().replace(/\s+/g, " ");
  return (OPT_OUT_KEYWORDS as readonly string[]).some((k) => k.toUpperCase() === norm || k === text.trim());
}

export function hasActiveMarketingConsent(consents: Consent[], channel: MessageChannel, now = new Date()): boolean {
  return consents.some((c) => {
    if (c.purpose !== "marketing") return false;
    if (c.channel !== channel) return false;
    if (!c.granted_at) return false;
    if (c.revoked_at) return false;
    void now;
    return true;
  });
}

/**
 * Decide whether a message can be sent now.
 * Transactional (authentication/utility) skips consent + quiet hours + frequency cap,
 * but still respects suppression. Marketing applies ALL guards.
 */
export function evaluateSendGuards(i: SendGuardInputs): SendDecision {
  // 5. Not suppressed
  if (i.customerSuppressed) return { action: "suppress", reason: "suppressed" };

  const marketing = i.category === "marketing";

  if (marketing) {
    // 1. Active marketing consent for that channel
    if (!hasActiveMarketingConsent(i.consents, i.marketingConsentChannel, i.now)) {
      return { action: "suppress", reason: "no_marketing_consent" };
    }
    // 2. Quiet hours -> reschedule
    const qh = i.quietHours ?? { start: "09:00", end: "21:00" };
    if (!isWithinQuietHours(i.now, i.timeZone, qh.start, qh.end)) {
      return { action: "reschedule", rescheduled_for: nextQuietHoursWindow(i.now, i.timeZone, qh.start, qh.end), reason: "quiet_hours" };
    }
    // 3. Frequency cap
    if (i.maxMarketingPer30Days > 0 && i.marketingSentLast30Days >= i.maxMarketingPer30Days) {
      return { action: "suppress", reason: "frequency_cap" };
    }
    // 7. Monthly budget
    if (i.monthlyMarketingBudget > 0 && i.marketingSentThisMonth >= i.monthlyMarketingBudget) {
      return { action: "hold", reason: "monthly_budget_exceeded" };
    }
  }

  // Channel selection: WhatsApp first, SMS fallback.
  let channel = i.preferredChannel;
  if (channel === "whatsapp" && i.numberOnWhatsApp === false) {
    if (i.smsFallbackEnabled && hasSmsConsentIfMarketing(i, marketing)) {
      channel = "sms";
    } else if (marketing) {
      return { action: "suppress", reason: "not_on_whatsapp" };
    }
  }
  return { action: "send", channel };
}

function hasSmsConsentIfMarketing(i: SendGuardInputs, marketing: boolean): boolean {
  if (!marketing) return true;
  return hasActiveMarketingConsent(i.consents, "sms", i.now);
}

/** Frequency-cap window helper. */
export const FREQUENCY_WINDOW_DAYS = 30;
