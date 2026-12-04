import { z } from "zod";
import { LOCALES, DEFAULT_LOCALE, type Locale } from "./types";

// Defaults exactly per spec section 2. All editable in admin settings.
export const DEFAULT_CONFIG = {
  default_locale: DEFAULT_LOCALE as Locale,
  supported_locales: [...LOCALES],
  timezone: "UTC",
  currency: "USD",

  gift_offer_name: "Free appetizer",
  gift_validity_days: 15,
  gift_redeemable_from_delay_days: 1,
  gift_requires_main_course: false,
  gift_reminder_days_after_issue: [5, 12],

  birthday_enabled: true,
  birthday_benefit_percent: 20,
  birthday_max_discount_amount: 0, // 0 = no cap; minor units; set by admin
  birthday_lead_days: 7,
  birthday_valid_days: 7,
  birthday_min_account_age_days: 14,

  referral_enabled: true,
  referral_friend_gets: "welcome_gift" as const,
  referral_reward_percent: 10,
  referral_reward_valid_days: 30,
  referral_reward_cap: 5, // per referrer per 90 days

  one_voucher_per_bill: true,

  marketing_quiet_hours: { start: "09:00", end: "21:00" },
  max_marketing_messages_per_customer_per_30_days: 4,
  monthly_marketing_message_budget: 0, // 0 = unset; minor units/message cap count; set by admin
  monthly_marketing_budget_warning_threshold: 0.8, // fraction

  feedback_message_delay_minutes: 45,
  winback_enabled: false,
  winback_after_days: { min: 30, max: 45 },

  otp_length: 6,
  otp_expiry_minutes: 5,
  otp_max_attempts: 3,
  otp_resend_cooldown_seconds: 30,

  order_delivery: "both" as "whatsapp" | "board" | "both",
  order_ack_timeout_seconds: 90,
  staff_whatsapp_numbers: [] as string[], // 1-3

  ai_model: "claude-haiku-4-5-20251001", // fast, low-cost; configurable
  ai_max_messages_per_session: 40,
  ai_max_tokens_per_session: 50000,

  data_retention_months_after_last_activity: 24,
} as const;

const LocaleEnum = z.enum(["en", "ar", "fr"]);

export const ConfigSchema = z.object({
  default_locale: LocaleEnum.default(DEFAULT_LOCALE),
  supported_locales: z.array(LocaleEnum).min(1).default([...LOCALES] as ["en", "ar", "fr"]),
  timezone: z.string().min(1).default("UTC"),
  currency: z.string().min(1).max(8).default("USD"),

  gift_offer_name: z.string().min(1).default("Free appetizer"),
  gift_validity_days: z.number().int().positive().default(15),
  gift_redeemable_from_delay_days: z.number().int().min(0).default(1),
  gift_requires_main_course: z.boolean().default(false),
  gift_reminder_days_after_issue: z.array(z.number().int().min(0)).default([5, 12]),

  birthday_enabled: z.boolean().default(true),
  birthday_benefit_percent: z.number().min(0).max(100).default(20),
  birthday_max_discount_amount: z.number().int().min(0).default(0),
  birthday_lead_days: z.number().int().min(0).default(7),
  birthday_valid_days: z.number().int().positive().default(7),
  birthday_min_account_age_days: z.number().int().min(0).default(14),

  referral_enabled: z.boolean().default(true),
  referral_friend_gets: z.enum(["welcome_gift"]).default("welcome_gift"),
  referral_reward_percent: z.number().min(0).max(100).default(10),
  referral_reward_valid_days: z.number().int().positive().default(30),
  referral_reward_cap: z.number().int().min(0).default(5),

  one_voucher_per_bill: z.boolean().default(true),

  marketing_quiet_hours: z
    .object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) })
    .default({ start: "09:00", end: "21:00" }),
  max_marketing_messages_per_customer_per_30_days: z.number().int().min(0).default(4),
  monthly_marketing_message_budget: z.number().int().min(0).default(0),
  monthly_marketing_budget_warning_threshold: z.number().min(0).max(1).default(0.8),

  feedback_message_delay_minutes: z.number().int().min(0).default(45),
  winback_enabled: z.boolean().default(false),
  winback_after_days: z.object({ min: z.number().int().min(0), max: z.number().int().min(0) }).default({ min: 30, max: 45 }),

  otp_length: z.number().int().min(4).max(10).default(6),
  otp_expiry_minutes: z.number().int().positive().default(5),
  otp_max_attempts: z.number().int().positive().default(3),
  otp_resend_cooldown_seconds: z.number().int().min(0).default(30),

  order_delivery: z.enum(["whatsapp", "board", "both"]).default("both"),
  order_ack_timeout_seconds: z.number().int().positive().default(90),
  staff_whatsapp_numbers: z.array(z.string()).max(3).default([]),

  ai_model: z.string().min(1).default("claude-haiku-4-5-20251001"),
  ai_max_messages_per_session: z.number().int().positive().default(40),
  ai_max_tokens_per_session: z.number().int().positive().default(50000),

  data_retention_months_after_last_activity: z.number().int().positive().default(24),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

/** Merge partial stored config over defaults, validating the result. */
export function resolveConfig(stored: unknown): AppConfig {
  const base = structuredClone(DEFAULT_CONFIG) as unknown;
  const merged =
    stored && typeof stored === "object"
      ? deepMerge(base as Record<string, unknown>, stored as Record<string, unknown>)
      : base;
  const parsed = ConfigSchema.safeParse(merged);
  return parsed.success ? parsed.data : (ConfigSchema.parse(base) as AppConfig);
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const [k, v] of Object.entries(source)) {
    if (v && typeof v === "object" && !Array.isArray(v) && typeof out[k] === "object" && out[k] !== null && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k] as Record<string, unknown>, v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}
