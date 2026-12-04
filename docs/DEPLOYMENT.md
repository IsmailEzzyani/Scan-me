# Deployment

## Supabase
1. Create a project (or `supabase start` locally; Docker). Note `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
2. Apply migrations: `supabase db push` (or `supabase migration up`); then `supabase db seed` / `psql -f supabase/seed.sql`. Migrations: `0001_init.sql`, `0002_rls.sql`, `0003_jobs.sql`. `service_role` only on server.
3. Enable `pg_cron` + `pg_net` for jobs, OR use an external scheduler hitting `POST /api/jobs/<name>` with `Authorization: Bearer JOB_SECRET`. See `0003_jobs.sql`.
4. Staff auth: create Supabase Auth users + `staff_users` rows (role admin|staff) OR PIN login (`/staff/login`; sha256 salt+pin). Change demo PINs.
5. Realtime: `orders` etc. enabled; staff board. RLS protects.

## App (Next.js, TypeScript only)
- `cp .env.example .env.local`, fill secrets. **HTTPS only in production.** Secure headers set in `next.config`. No secrets in client (`NEXT_PUBLIC_*` are non-secret).
- `npm ci && npm run build && npm start`.
- Vercel/any Node host. Set env. `NEXT_PUBLIC_APP_URL`.

## Providers (mock → real by env; everything works locally with no real credentials)
- WhatsApp: `WHATSAPP_PROVIDER=mock|cloud` + `WHATSAPP_PHONE_NUMBER_ID/ACCESS_TOKEN/...`. Webhook `GET/POST /api/webhooks/whatsapp`; verify `WHATSAPP_APP_SECRET` signature; `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Set Meta callback URL `${APP_URL}/api/webhooks/whatsapp`.
- SMS: `SMS_PROVIDER=mock|http`, `SMS_API_KEY`, `SMS_ENDPOINT`, `SMS_FALLBACK_ENABLED`.
- AI: `AI_PROVIDER=mock|anthropic`, `ANTHROPIC_API_KEY`, `AI_MODEL`.
- Email: `EMAIL_PROVIDER=mock|resend`, `RESEND_API_KEY`, `EMAIL_FROM`.
- Rate limit: `UPSTASH_REDIS_REST_URL/TOKEN` (in-memory fallback local).
- Analytics: `POSTHOG_KEY` (no PII).

## WhatsApp onboarding
1. Meta Business + WhatsApp Business Account; add + verify phone; set display name.
2. Create + submit templates (en/ar/fr) — see `docs/WHATSAPP_TEMPLATES.md`; native AR/FR review.
3. Set webhook + verify token; subscribe `messages` + `message_status`.
4. Set `STAFF_WHATSAPP_NUMBERS` (1-3). Staff opt-in for own alerts.
5. Confirm `docs/COMPLIANCE_CHECKLIST.md`.

## Jobs / cron
`POST /api/jobs/<name>` (Bearer JOB_SECRET) or `npm run jobs <name>`:
- `dispatch-messages` every minute
- `order-escalation` every minute
- `expire-vouchers` hourly
- `activate-scheduled` daily
- `daily-birthday` 09:00 restaurant time
- `data-retention-cleanup` daily
All idempotent + safe to retry. `order-escalation` + per-order retry logic.

## Backup
Supabase PITR / `pg_dump`. Test restore. Keep secrets in a vault. `service_role` key is a secret.

## CI
`.github/workflows/ci.yml`: lint + typecheck + unit + build; E2E scaffold (needs supabase local). `npm run test:all`.
