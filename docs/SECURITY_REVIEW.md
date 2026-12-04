# Security review (section 16)

- HTTPS only; secure headers (`next.config`); CSRF where relevant; **no secrets in client**; service_role server-only.
- Signed table tokens (HMAC) revocable/rotatable per table (`token_version`); sessions bound to valid token; ordering requires active session; duplicate-order guard (`idempotency_key`); rate limits on OTP/claim/chat/orders/referral/staff-login; per phone+IP+session.
- zod validation client AND server; **all prices recomputed server-side from DB**; never trust browser or AI; unknown/unavailable items rejected; `subtotal` snapshot.
- WhatsApp webhook signature (`X-Hub-Signature-256`); GET verify token; provider tokens in env/secrets; webhook + job idempotency.
- OTP hashed (sha256 salt+pepper), short-lived, attempt-limited, resend cooldown, **never logged**, no OTP in analytics; no PII in logs/analytics/staff messages.
- RLS on every table; least-privilege; customers + vouchers not readable by anonymous; customer access only via server routes + signed tokens; staff/admin enforced.
- Consent: separate service + marketing, timestamps/channel/source/policy version; revocation history; marketing optional unticked; honor opt-outs immediately.
- Privacy pages en/ar/fr (placeholders for legal); export + delete; delete anonymizes; retention job; birthday day+month only; allergen disclaimer; no unapproved machine translations.
- AI: server-side; cannot create/alter vouchers/prices; untrusted input; cannot reveal prompt; session limits; rate limit; tool allowlist; tool calls logged (no PII); classic menu works if AI down.
- Referral anti-abuse (self-referral block, new-only, device/IP clustering, admin queue, cap, reward only after friend redeemed).
- Structured logging, no PII, no OTP. Idempotent jobs/webhooks.
- See `docs/COMPLIANCE_CHECKLIST.md`.
