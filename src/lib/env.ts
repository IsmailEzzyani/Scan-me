// Server-only environment. Validated at boot. Secrets NEVER sent to client. (spec section 16, 22)

import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),

  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),

  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().optional(),
  AI_PROVIDER: z.enum(["mock", "anthropic"]).default("mock"),

  WHATSAPP_PROVIDER: z.enum(["mock", "cloud"]).default("mock"),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),

  SMS_PROVIDER: z.enum(["mock", "http"]).default("mock"),
  SMS_API_KEY: z.string().optional(),
  SMS_ENDPOINT: z.string().optional(),
  SMS_FALLBACK_ENABLED: z.coerce.boolean().default(true),

  EMAIL_PROVIDER: z.enum(["mock", "resend"]).default("mock"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("TableGift <gifts@example.com>"),

  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  POSTHOG_KEY: z.string().optional(),
  POSTHOG_HOST: z.string().default("https://us.i.posthog.com"),

  TABLE_TOKEN_SECRET: z.string().default("dev-table-token-secret-change-me"),
  WALLET_LINK_SECRET: z.string().default("dev-wallet-link-secret-change-me"),
  OTP_PEPPER: z.string().default("dev-otp-pepper-change-me"),
  IP_HASH_SALT: z.string().default("dev-ip-salt-change-me"),
  SESSION_SECRET: z.string().default("dev-session-secret-change-me"),

  ORDER_DELIVERY: z.enum(["whatsapp", "board", "both"]).default("both"),
  STAFF_WHATSAPP_NUMBERS: z.string().default(""), // comma-separated
  RESTAURANT_TIMEZONE: z.string().default("UTC"),

  JOB_SECRET: z.string().default("dev-job-secret-change-me"),

  ENABLE_DEV_OUTBOX: z.coerce.boolean().default(false),
  SHOW_DEMO_QR: z.coerce.boolean().default(true),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;
const SECRET_KEYS = [
  "TABLE_TOKEN_SECRET",
  "WALLET_LINK_SECRET",
  "OTP_PEPPER",
  "IP_HASH_SALT",
  "SESSION_SECRET",
  "JOB_SECRET",
] as const;

export function assertStrongProductionSecrets(e: Env): void {
  if (process.env.NODE_ENV !== "production") return;
  for (const key of SECRET_KEYS) {
    const val = e[key];
    if (!val || val.length < 32 || val.startsWith("dev-") || val.includes("change-me")) {
      throw new Error(`Insecure ${key} in production: must be >= 32 chars and not a dev placeholder`);
    }
  }
}

export function env(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Fail loudly at boot in production; be lenient in dev.
    if (process.env.NODE_ENV === "production") throw new Error("Invalid environment: " + parsed.error.message);
    cached = EnvSchema.parse({ ...process.env });
    return cached;
  }
  assertStrongProductionSecrets(parsed.data);
  cached = parsed.data;
  return cached;
}

export function staffWhatsappNumbers(e: Env = env()): string[] {
  return e.STAFF_WHATSAPP_NUMBERS.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 3);
}
