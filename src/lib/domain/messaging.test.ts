import { describe, it, expect } from "vitest";
import { evaluateSendGuards, hasActiveMarketingConsent, isOptOutKeyword, OPT_OUT_KEYWORDS, type SendGuardInputs } from "./messaging";
import type { Consent } from "./types";

const NOW = new Date("2026-06-15T12:00:00Z"); // 12:00 UTC

function marketingConsent(channel = "whatsapp", revoked = false): Consent {
  return { customer_id: "c1", purpose: "marketing", channel: channel as Consent["channel"], granted_at: "2026-06-01T00:00:00Z", revoked_at: revoked ? "2026-06-10T00:00:00Z" : null, source: "form", policy_version: "1" };
}

function baseMarketing(over: Partial<SendGuardInputs> = {}): SendGuardInputs {
  return {
    category: "marketing", preferredChannel: "whatsapp", consents: [marketingConsent()], customerSuppressed: false, marketingConsentChannel: "whatsapp",
    now: NOW, timeZone: "UTC", marketingSentLast30Days: 0, maxMarketingPer30Days: 4, monthlyMarketingBudget: 0, marketingSentThisMonth: 0, smsFallbackEnabled: true, ...over,
  };
}

describe("send guards (hard rule 2)", () => {
  it("marketing without active consent -> suppress", () => {
    expect(evaluateSendGuards(baseMarketing({ consents: [] })).action).toBe("suppress");
  });
  it("revoked consent -> suppress", () => {
    expect(evaluateSendGuards(baseMarketing({ consents: [marketingConsent("whatsapp", true)] })).action).toBe("suppress");
  });
  it("service-only consent does NOT satisfy marketing", () => {
    const svc: Consent = { customer_id: "c1", purpose: "service", channel: "whatsapp", granted_at: "2026-06-01", revoked_at: null, source: "form", policy_version: "1" };
    expect(evaluateSendGuards(baseMarketing({ consents: [svc] })).action).toBe("suppress");
  });
  it("suppressed customer -> suppress", () => expect(evaluateSendGuards(baseMarketing({ customerSuppressed: true })).action).toBe("suppress"));
  it("ok when consent + within quiet hours + under cap", () => expect(evaluateSendGuards(baseMarketing()).action).toBe("send"));

  // quiet hours 09:00-21:00
  it("outside quiet hours -> reschedule to next window", () => {
    const early = new Date("2026-06-15T05:00:00Z"); // 05:00
    const d = evaluateSendGuards(baseMarketing({ now: early }));
    expect(d.action).toBe("reschedule");
  });
  it("boundary 09:00 allowed, 21:00 not", () => {
    expect(evaluateSendGuards(baseMarketing({ now: new Date("2026-06-15T09:00:00Z") })).action).toBe("send");
    expect(evaluateSendGuards(baseMarketing({ now: new Date("2026-06-15T21:00:00Z") })).action).toBe("reschedule");
  });
  it("quiet hours apply in restaurant timezone", () => {
    // 05:00 UTC = 01:00 in New York -> outside
    expect(evaluateSendGuards(baseMarketing({ now: new Date("2026-06-15T05:00:00Z"), timeZone: "America/New_York" })).action).toBe("reschedule");
  });

  // frequency cap
  it("frequency cap blocks 5th marketing in 30d", () => expect(evaluateSendGuards(baseMarketing({ marketingSentLast30Days: 4 })).action).toBe("suppress"));
  it("at 3 allowed", () => expect(evaluateSendGuards(baseMarketing({ marketingSentLast30Days: 3 })).action).toBe("send"));

  // monthly budget
  it("monthly budget exceeded -> hold", () => expect(evaluateSendGuards(baseMarketing({ monthlyMarketingBudget: 100, marketingSentThisMonth: 100 })).action).toBe("hold"));

  // transactional skips consent + quiet hours + cap
  it("transactional utility needs no marketing consent + ignores quiet hours + cap", () => {
    const d = evaluateSendGuards({ category: "utility", preferredChannel: "whatsapp", consents: [], customerSuppressed: false, marketingConsentChannel: "whatsapp", now: new Date("2026-06-15T03:00:00Z"), timeZone: "UTC", marketingSentLast30Days: 999, maxMarketingPer30Days: 4, monthlyMarketingBudget: 1, marketingSentThisMonth: 999, smsFallbackEnabled: true });
    expect(d.action).toBe("send");
  });
  it("authentication category transactional", () => {
    expect(evaluateSendGuards({ category: "authentication", preferredChannel: "whatsapp", consents: [], customerSuppressed: false, marketingConsentChannel: "whatsapp", now: new Date("2026-06-15T03:00:00Z"), timeZone: "UTC", marketingSentLast30Days: 0, maxMarketingPer30Days: 4, monthlyMarketingBudget: 0, marketingSentThisMonth: 0, smsFallbackEnabled: true }).action).toBe("send");
  });
  it("suppressed applies to transactional too", () => {
    expect(evaluateSendGuards({ category: "utility", preferredChannel: "whatsapp", consents: [], customerSuppressed: true, marketingConsentChannel: "whatsapp", now: NOW, timeZone: "UTC", marketingSentLast30Days: 0, maxMarketingPer30Days: 4, monthlyMarketingBudget: 0, marketingSentThisMonth: 0, smsFallbackEnabled: true }).action).toBe("suppress");
  });

  // WhatsApp first + SMS fallback
  it("WhatsApp first", () => expect((evaluateSendGuards(baseMarketing()) as { channel: string }).channel).toBe("whatsapp"));
  it("SMS fallback when not on WhatsApp + marketing SMS consent", () => {
    const d = evaluateSendGuards(baseMarketing({ numberOnWhatsApp: false, consents: [marketingConsent("whatsapp"), marketingConsent("sms")] }));
    expect((d as { channel: string }).channel).toBe("sms");
  });
  it("not on WhatsApp + no SMS consent (marketing) -> suppress", () => expect(evaluateSendGuards(baseMarketing({ numberOnWhatsApp: false })).action).toBe("suppress"));
});

describe("hasActiveMarketingConsent", () => {
  it("requires purpose=marketing + granted + not revoked + channel match", () => {
    expect(hasActiveMarketingConsent([marketingConsent()], "whatsapp")).toBe(true);
    expect(hasActiveMarketingConsent([marketingConsent("sms")], "whatsapp")).toBe(false);
    expect(hasActiveMarketingConsent([marketingConsent("whatsapp", true)], "whatsapp")).toBe(false);
  });
});

describe("STOP handling", () => {
  it("all opt-out keywords recognized (multilingual)", () => {
    for (const k of OPT_OUT_KEYWORDS) expect(isOptOutKeyword(k)).toBe(true);
  });
  it("case + whitespace insensitive", () => { expect(isOptOutKeyword(" stop ")).toBe(true); expect(isOptOutKeyword("Stop")).toBe(true); });
  it("Arabic + French opt-outs", () => { expect(isOptOutKeyword("إيقاف")).toBe(true); expect(isOptOutKeyword("إلغاء الاشتراك")).toBe(true); expect(isOptOutKeyword("ARRET")).toBe(true); expect(isOptOutKeyword("ARRÊT")).toBe(true); });
  it("non keyword false", () => expect(isOptOutKeyword("hello")).toBe(false));
});
