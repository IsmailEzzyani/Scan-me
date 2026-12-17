// Provider factory — real providers switched on by env; mocks for local dev. (spec section 0.5, 3)

import { env } from "@/lib/env";
import { MockWhatsAppProvider, CloudWhatsAppProvider, type WhatsAppProvider } from "./whatsapp";
import { MockSmsProvider, HttpSmsProvider, type SmsProvider } from "./sms";
import { MockEmailProvider, ResendEmailProvider, type EmailProvider } from "./email";
import { MockAiProvider, AnthropicAiProvider, type AiProvider } from "./ai";
import { InMemoryRateLimiter, UpstashRateLimiter, type RateLimiter } from "./ratelimit";
import { NoopAnalytics, PosthogAnalytics, type Analytics } from "./analytics";

let _wa: WhatsAppProvider | null = null;
let _sms: SmsProvider | null = null;
let _email: EmailProvider | null = null;
let _ai: AiProvider | null = null;
let _rl: RateLimiter | null = null;
let _analytics: Analytics | null = null;

// A shared mock instance so tests/dev can inspect outboxes.
export const mockWhatsapp = new MockWhatsAppProvider();
export const mockSms = new MockSmsProvider();
export const mockEmail = new MockEmailProvider();

export function whatsappProvider(): WhatsAppProvider {
  if (_wa) return _wa;
  const e = env();
  if (e.WHATSAPP_PROVIDER === "cloud" && e.WHATSAPP_PHONE_NUMBER_ID && e.WHATSAPP_ACCESS_TOKEN) {
    _wa = new CloudWhatsAppProvider(e.WHATSAPP_PHONE_NUMBER_ID, e.WHATSAPP_ACCESS_TOKEN);
  } else {
    _wa = mockWhatsapp;
  }
  return _wa;
}

export function smsProvider(): SmsProvider {
  if (_sms) return _sms;
  const e = env();
  if (e.SMS_PROVIDER === "http" && e.SMS_API_KEY && e.SMS_ENDPOINT) _sms = new HttpSmsProvider(e.SMS_API_KEY, e.SMS_ENDPOINT);
  else _sms = mockSms;
  return _sms;
}

export function emailProvider(): EmailProvider {
  if (_email) return _email;
  const e = env();
  if (e.EMAIL_PROVIDER === "resend" && e.RESEND_API_KEY) _email = new ResendEmailProvider(e.RESEND_API_KEY, e.EMAIL_FROM);
  else _email = mockEmail;
  return _email;
}

export function aiProvider(): AiProvider {
  if (_ai) return _ai;
  const e = env();
  if (e.AI_PROVIDER === "anthropic" && e.ANTHROPIC_API_KEY) _ai = new AnthropicAiProvider(e.ANTHROPIC_API_KEY);
  else _ai = new MockAiProvider();
  return _ai;
}

export function rateLimiter(): RateLimiter {
  if (_rl) return _rl;
  const e = env();
  if (e.UPSTASH_REDIS_REST_URL && e.UPSTASH_REDIS_REST_TOKEN) {
    _rl = new UpstashRateLimiter(e.UPSTASH_REDIS_REST_URL, e.UPSTASH_REDIS_REST_TOKEN);
  } else if (process.env.NODE_ENV === "production" && process.env.MULTI_INSTANCE === "true") {
    throw new Error("UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in multi-instance production");
  } else {
    _rl = new InMemoryRateLimiter();
  }
  return _rl;
}

export function analytics(): Analytics {
  if (_analytics) return _analytics;
  const e = env();
  _analytics = e.POSTHOG_KEY ? new PosthogAnalytics(e.POSTHOG_KEY, e.POSTHOG_HOST) : new NoopAnalytics();
  return _analytics;
}
