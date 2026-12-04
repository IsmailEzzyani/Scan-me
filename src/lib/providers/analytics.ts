// Analytics (PostHog) — NO PII. Only whitelisted event names + safe props. (spec section 17 + hard rule 4)

export const EVENT_NAMES = [
  "scan",
  "gift_yes",
  "gift_later",
  "form_started",
  "form_completed",
  "otp_sent",
  "otp_verified",
  "gift_issued",
  "wallet_opened",
  "chat_started",
  "chat_message",
  "item_added",
  "order_submitted",
  "order_acknowledged",
  "feedback_submitted",
  "google_clicked",
  "voucher_redeemed",
  "referral_link_shared",
  "referral_friend_joined",
  "referral_reward_issued",
  "message_sent",
  "message_delivered",
  "message_read",
  "message_failed",
  "opt_out",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

// keys that must never appear in analytics props
const PII_KEYS = new Set(["name", "email", "phone", "phone_e164", "customer_id", "ip", "comment", "code", "bill_ref", "address", "birthday", "full_name"]);

export function sanitizeProps(props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (PII_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (v == null) out[k] = v;
  }
  return out;
}

export interface Analytics {
  capture(event: EventName, props?: Record<string, unknown>, distinctId?: string): void | Promise<void>;
}

export class NoopAnalytics implements Analytics {
  capture(): void {}
}

export class PosthogAnalytics implements Analytics {
  constructor(private readonly key: string, private readonly host = "https://us.i.posthog.com") {}
  async capture(event: EventName, props?: Record<string, unknown>, distinctId?: string): Promise<void> {
    try {
      await fetch(`${this.host}/capture/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: this.key, event, distinct_id: distinctId ?? "anonymous", properties: sanitizeProps(props ?? {}) }),
      });
    } catch {
      /* analytics must never break the app */
    }
  }
}
