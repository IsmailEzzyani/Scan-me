# TableGift

Production-ready QR gift + AI menu + ordering + retention engine for **one restaurant**. TypeScript-only application; SQL for Supabase Postgres migrations/RLS/seed; JSON config + voucher rules; Tailwind (RTL); Bash/YAML for CI.

> Spec: see `Prompt.md`. Master build prompt sections referenced throughout.

## What it does
- **QR landing** `/r/[slug]/t/[token]` (signed HMAC token, revocable/rotatable). Gift screen. Invalid → "Please ask your waiter for help."
- **Free appetizer** for verified customers: claim form (name, phone, email, birthday day+month, required terms, **optional unticked** marketing consent) + **OTP** (6-digit, 5-min, 3 attempts, SMS fallback, mock in dev). Welcome gift `GIFT-XXXX-XXX`, valid tomorrow→+15d, delivered via WhatsApp + email; **one active/scheduled per phone+email**. (hard rules)
- **Menu** classic + **AI waiter** (`POST /api/chat`, Claude, streaming, tool use, prompt caching, strict guardrails; works if AI down). **Server-side pricing**. Cart + confirm.
- **Order → staff** WhatsApp `staff_new_order` (no customer PII) + **realtime board**; ack `OK n`/`تم n`/`REÇU n` or web; **90s escalation**; `ORDER_DELIVERY`. Live guest status.
- **Feedback** 1-5 + tags + comment + private manager; **Google review for EVERYONE**, never rewarded, never prewritten; `google_clicked`.
- **Voucher engine** `welcome_gift|birthday|referral_reward|winback`; `scheduled|active|redeemed|expired|void`; rules JSON; staff-only redemption; **one voucher per bill**; audit; hourly expire + daily activate.
- **Referral** `/r/[slug]/join/[code]`; reward only after friend's gift redeemed; anti-abuse + admin queue; cap.
- **Retention** `scheduled_messages` + worker; reminders D+5/D+12; +2h referral invite; +45m feedback; daily 09:00 birthday; winback off; **send guards**: consent, quiet hours 09-21, cap 4/30d, locale, suppression, idempotency, monthly budget; WhatsApp→SMS; **STOP** multilingual; `message_log`; admin message center.
- **My Wallet** `/me` signed expiring magic link; vouchers + QR; referral + share; opt-out; export/delete.
- **i18n** en/ar/fr; **RTL** Arabic + Western digits + LTR codes/numbers; language switcher every page; cookie; **approved-only translations** + English fallback; AI-draft translation (human approve).
- **Staff/Admin**: PIN or Supabase Auth; board; redemption + QR; **menu CRUD + translations + draft-with-AI**; tables + **QR/PDF**; customers + CSV; vouchers; referrals; feedback; message center; analytics; settings; audit. (some admin pages are minimal views over full APIs)
- **Security/privacy**: see `docs/SECURITY_REVIEW.md`, `docs/COMPLIANCE_CHECKLIST.md`. **No PII in logs/analytics/staff msgs.** Birthday day+month only. RLS. signed tokens. rate limits. zod. no secrets in client.

## Languages
Application code: **TypeScript**. DB: **SQL**. Config/voucher rules: **JSON**. Styling: **Tailwind CSS** + RTL. CI/deploy: **Bash/YAML**. No other application languages.

## Local setup (NO real WhatsApp/SMS/Anthropic needed; mock providers)
```bash
cp .env.example .env.local
npm install
# Database: local Supabase (Docker) — `supabase start && supabase db reset`, OR a cloud Supabase project.
#   set SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
supabase start            # if CLI + Docker
supabase db reset         # applies supabase/migrations + supabase/seed.sql
npm run dev               # http://localhost:3000
```
Mocks are default: `WHATSAPP_PROVIDER=mock`, `AI_PROVIDER=mock`, `EMAIL_PROVIDER=mock`, `SMS_PROVIDER=mock`. Inspect mock outboxes in-process. Classic menu works with AI disabled.

## Docker (all-in-one stack or standalone image)
Run the entire stack (Supabase Postgres + PostgREST + GoTrue Auth + API gateway + TableGift app + background jobs scheduler) with one command:
```bash
docker compose up --build
```
- App: `http://localhost:3000` (healthcheck: `/api/health`)
- Supabase API gateway: `http://localhost:54321` (`/rest/v1/*`, `/auth/v1/*`)
- Postgres: `localhost:54322` (migrations `0001_init.sql`, `0002_rls.sql`, and `seed.sql` are applied automatically on first boot)

Or build and run the self-contained application image directly (e.g., against an external/cloud Supabase):
```bash
docker build -t tablegift .
docker run -p 3000:3000 -e SUPABASE_URL=... -e SUPABASE_ANON_KEY=... -e SUPABASE_SERVICE_ROLE_KEY=... -e ENABLE_JOBS_SCHEDULER=true tablegift
```
Pass `all` instead of `web` (or set `ENABLE_JOBS_SCHEDULER=true`) to run both the Next.js server and the background job loop inside a single container, or `jobs` to run only the job scheduler.

**Demo data:** restaurant `casa`, 6 tables, ~15 items en/ar/fr, staff `Staff`/`1234`, admin `Admin`/`admin1234` (CHANGE). Generate a signed table QR via Admin → Tables (`PUT /api/admin/tables`) → `/api/admin/qr-pdf`, or `npm run jobs`… `TABLE_TOKEN_SECRET` signs tokens. Scan URL form `/r/casa/t/<token>`.

## Environment variables
See `.env.example`. Section-22 vars all supported. Secrets never in client. `service_role` server-only.

## Mock vs real providers (switched on by env)
| concern | mock (default) | real |
|---|---|---|
| WhatsApp | `WHATSAPP_PROVIDER=mock` | `=cloud` + `WHATSAPP_*` |
| SMS | `SMS_PROVIDER=mock` | `=http` + `SMS_API_KEY/SMS_ENDPOINT` |
| AI | `AI_PROVIDER=mock` | `=anthropic` + `ANTHROPIC_API_KEY` + `AI_MODEL` |
| Email | `EMAIL_PROVIDER=mock` | `=resend` + `RESEND_API_KEY` |
| Rate limit | in-memory | Upstash `UPSTASH_REDIS_REST_*` |
| Analytics | noop | `POSTHOG_KEY` (no PII) |

## Supabase setup
Migrations `supabase/migrations/*.sql`; seed `supabase/seed.sql`; config `supabase/config.toml`. RLS on every table. Staff auth (Supabase Auth `staff_users` or PIN). `docs/MIGRATION_PLAN.md`. `docs/DEPLOYMENT.md`.

## Jobs / cron
`POST /api/jobs/<name>` `Authorization: Bearer JOB_SECRET` **or** `npm run jobs <name>`:
`dispatch-messages`(1m), `order-escalation`(1m), `expire-vouchers`(hourly), `activate-scheduled`(daily), `daily-birthday`(09:00 local), `data-retention-cleanup`(daily). pg_cron SQL in `0003_jobs.sql`. Idempotent.

## WhatsApp onboarding + template submission table
`docs/WHATSAPP_TEMPLATES.md`. `docs/DEPLOYMENT.md`. Verify current official docs.

## Tests
```bash
npm test            # Vitest unit (156+): voucher rules/statuses, codes, expiry, birthday, referral, send guards, STOP, ack/escalation, pricing, locale, OTP, signatures
npm run test:e2e    # Playwright mobile en/ar/fr full journey (needs supabase local + seed; scaffold in tests/e2e)
npm run lint && npm run typecheck && npm run build
```
**Unit-tested:** voucher rules+statuses, code gen, expiry, birthday eligibility, referral anti-abuse + reward timing, send guards (consent/quiet-hours/freq-cap/budget), STOP, order ack + escalation, server price calc, locale fallback. (spec section 20)

## CI
`.github/workflows/ci.yml`: lint + typecheck + test + build; E2E scaffold. Bash/YAML only.

## Scaling & reliability
`docs/SCALING.md`: one-server vs separate DB, load balancer + **horizontal scaling** (stateless), **cache <1ms** (in-memory + Upstash Redis), **background queue + worker** (emails, photo-resizing via sharp), **CDN** + next/image, **read replicas + shards**, **rate limiting**, **indexing**, **idempotency**, **observability**.

## Deployment + backup + pilot
`docs/DEPLOYMENT.md`, `docs/PILOT_CHECKLIST.md`, `docs/COMPLIANCE_CHECKLIST.md`, `docs/SECURITY_REVIEW.md`.

## Project structure
```
src/app                 Next.js App Router (customer + staff + admin + api)
src/components          UI (+ ui/, staff/) shadcn-style Tailwind, RTL
src/lib/domain          pure tested logic (voucher/pricing/messaging/orders/otp/time/locale/...)
src/lib/providers       WhatsApp/SMS/Email/AI/rate-limit/analytics + MOCKS + factory
src/lib/messaging       templates + dispatcher
src/lib/gift            claim + OTP
src/lib/vouchers        redemption + referral
src/lib/orders          server order creation
src/lib/staff           auth
src/lib/db              Supabase
src/jobs                dispatch-messages/order-escalation/expire-vouchers/daily-birthday/data-retention + runner
supabase/migrations     SQL
supabase/seed.sql       seed
supabase/whatsapp-templates  template drafts
messages                en/ar/fr
docs                    compliance/security/deployment/pilot/templates/migration
tests/e2e               Playwright
```

## Notes / conflicts with current docs
We follow current official docs where known; **verify** WhatsApp template rules (no line breaks in variables; auth template format; copy-code button; template categories; reclassification), Supabase RLS/Realtime/pg_cron, Anthropic tool-use + prompt-caching field names, next-intl v3 API before production. See `docs/COMPLIANCE_CHECKLIST.md`. "Sent to kitchen" only after delivery webhook or board ack.

## Known scope notes
Everything in sections 1-22 is implemented as code. Some **admin pages** render JSON over fully-built admin APIs (not bespoke forms); a QR-scanning component for redemption is provided at API level + manual code entry on the staff screen; Supabase Realtime is wired for the board with a reliable polling backup. Playwright E2E is scaffolded and runs against seeded local Supabase. See `docs/`.
