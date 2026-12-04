# TableGift — Project Overview & Complete File Inventory

> **What this file is.** A complete, plain-language map of this repository: what the project is, how it is built, **every file** and what it does, and the **important things** you must know (hard rules, invariants, security, configuration, testing). It is documentation only; it changes no code.
>
> **What this project is.** **TableGift** — a production-ready *QR gift + AI menu + ordering + retention engine for ONE restaurant*. A QR code on each table says "Scan for the menu". The scan opens a mobile web page that (1) offers a **free appetizer** gift in exchange for OTP-verified customer data, (2) offers an **AI menu chat** (plus a classic menu) that helps guests decide and build an order, (3) sends orders to staff on **WhatsApp** with a **web board** backup, (4) collects **feedback** and *always* offers (never gates) a **Google review**, and (5) runs an automated **retention engine** over WhatsApp/SMS/email: gift reminders, birthday offers, bring-a-friend referral rewards, and (optional) winback.
>
> **The original spec.** `Prompt.md` — "TABLEGIFT: MASTER BUILD PROMPT (single restaurant)"; hard rules in its section 21; env vars in section 22. `README.md` is the quick-start.
>
> **Companion file.** `BACKEND_DESIGN.md` — the **graphical backend design** (Mermaid diagrams: system context, layering, sequence flows, ER model, jobs, deployment topology) and **how the backend runs**. Read that for architecture; read this for the file inventory and rules.
>
> **Language policy.** Application code: **TypeScript only**. DB: **SQL** (Supabase Postgres migrations + RLS + seed). Config/voucher rules: **JSON**. Styling: **Tailwind CSS** + RTL. CI/deploy: **Bash/YAML**. No other application languages. Customer languages: **English (default), Arabic (RTL), French**.

---

## Table of contents

1. [What it does (feature map)](#1-what-it-does-feature-map)
2. [Tech stack](#2-tech-stack)
3. [How it runs (short version)](#3-how-it-runs-short-version)
4. [Architecture at a glance](#4-architecture-at-a-glance)
5. [Complete file inventory](#5-complete-file-inventory)
6. [The important things](#6-the-important-things)
7. [Default configuration values](#7-default-configuration-values)
8. [Environment variables](#8-environment-variables)
9. [Background jobs](#9-background-jobs)
10. [Glossary](#10-glossary)

---

## 1. What it does (feature map)

### Customer journey (guest, mobile)

1. **Scan** a table QR → `/r/[slug]/t/[token]`. The token is an **HMAC-signed table token** (`restaurant_id`, `table_id`, `token_version`, `issued_at`; secret `TABLE_TOKEN_SECRET`; revocable/rotatable by bumping `tables.token_version`). Invalid/revoked token → friendly "Please ask your waiter for help." **A session** (`POST /api/session`) is created and bound to the table; ordering requires an active session. *(Hard rule 5: the menu is never blocked behind the data form.)*
2. **Gift offer** — "Would you like a FREE APPETIZER on your next visit?" **Yes** → claim; **Maybe later** → menu (nothing blocked).
3. **Claim** — form: name, phone (E.164 via libphonenumber-js), email, birthday **day + month only** (never year; locked after signup; admin-only changes), **required** service-consent checkbox (not pre-ticked), **optional, unticked** marketing consent, optional referral code. **OTP** 6-digit, 5-min expiry, 3 attempts, resend cooldown 30 s, rate-limited per phone + IP + session; **hashed** (SHA-256 salt + `OTP_PEPPER`, timing-safe compare); **never logged**; WhatsApp `otp_verify` authentication template + **SMS fallback** + explicit "Send by SMS". Success → short-lived signed **`verifiedToken`** (10-min HMAC proof bound to phone + restaurant, `SESSION_SECRET`).
4. **Welcome gift** (only after OTP success; only after consent) — voucher type `welcome_gift`, benefit `free_item`, code `GIFT-XXXX-XXX` (unambiguous alphabet, no 0/O/1/I, crypto-random, collision-retried), status `scheduled`→`active`, **valid from next local midnight + `gift_redeemable_from_delay_days` (1)**, **expires at issue + `gift_validity_days` (15)**, restaurant timezone. **One active/scheduled welcome gift per phone AND per email** (app checks + partial unique DB index); consumed/expired → not re-issued. **Transactional delivery** (no marketing consent needed; no promo content): WhatsApp `gift_code_delivery` + **email** (via background queue). **Signed expiring wallet magic link** `/me?token=…` (HMAC, 30-day TTL, `WALLET_LINK_SECRET`, renewable). **QR** for the code shown. **Marketing reminders** (D+5, D+12 `gift_reminder_1/2`; cancel if redeemed/expired) **only if marketing consent** + all send guards.
5. **Menu** — classic menu **always works regardless of AI**; categories + items + **approved translations only**, fallback requested→English→base; server prices (minor units); allergens + tags; photos; **allergen disclaimer always shown**; language switcher on every page (cookie `tg_locale`, no auto-switch). Optional **AI tab**.
6. **AI waiter** — `POST /api/chat`, server-side Claude (Anthropic), **SSE transport** (`text/event-stream`; full result emitted as `reply`/`cart`/`order_submitted`/`fallback`/`done` events; provider token streaming not piped through; spec calls it streaming), **tool use** with a strict allowlist, **prompt caching**, runtime system prompt with menu JSON + restaurant + table + locale + boundaries, session caps (40 messages / 50 000 tokens), rate limits (30/min/session + 60/min/IP), **explicit guest confirmation before `submit_order`**, **server re-validates prices/items**, **AI can never create/alter vouchers or prices**, `get_my_offers` read-only, **classic menu fallback if AI down**, mock provider works with no credentials, no system-prompt leakage. Per-session cart persisted in `sessions.cart`.
7. **Order** — `POST /api/orders`. Cart lines are `{item_id, quantity, notes}` **only**; **prices/totals from the client or AI are ignored; recomputed server-side from DB**; unknown/unavailable items rejected; quantity sanity; **duplicate-order guard** (`idempotency_key`, unique `(session_id, idempotency_key)`); active session bound to table re-verified; **atomic order number** (`next_order_number()`); `orders` + `order_items` snapshots (name + unit price at time of order); **staff notification** `staff_new_order` (utility; **NO customer PII**; order#, table, items, notes, allergy, `OK n` hint) to 1–3 staff numbers, `order_delivery = whatsapp|board|both`, SMS fallback; `order_notifications`; `order_submitted` event; **feedback scheduled +45 min** (marketing; guards at send time); guest live status `kitchenView` (`sending → sent_to_kitchen → confirmed → served`, `please_call_waiter` on `needs_attention`); Supabase Realtime + reliable polling backup; `GET /api/orders/[id]` public-safe (no PII).
8. **Order acknowledgement + escalation** — staff ack via web (`POST /api/staff/orders/[id]/status`) or **WhatsApp inbound** `OK n` / `تم n` / `REÇU n` / `RECU n` (multilingual, case-insensitive, signature-verified); **90 s `order_ack_timeout_seconds`**; `order-escalation` job **resends to same number + alerts a second number + `needs_attention` + guest fallback**; idempotent; `order_acknowledged` event.
9. **Staff board** — `/staff/board`, staff auth (PIN or Supabase Auth, `staff|admin`), order list + items + allergy flag + needs_attention, filters, sound alert on new order, status transitions `acknowledged→preparing→served|cancelled`, 2.5 s polling + Realtime; `ORDER_DELIVERY`.
10. **Redemption (staff-only)** — `POST /api/staff/redeem` + preview `GET`. Code normalization (uppercase, trim spaces); re-checks **server-side**: exists, not void, not already redeemed, not expired, valid-from reached, same restaurant, **one voucher per bill** (`bill_ref` not already used on another redeemed voucher); **optimistic concurrency** (`.eq("status", prev)`); `redeemed_at/by`, `bill_total` minor units, `bill_ref`; **audit** `voucher.redeem`; `voucher_redeemed` event; **rules** (`min_spend`, `max_discount`, `requires_main_course`, `applies_to`, `free_item_ref`) in JSON; **never rewarded reviews etc.**; `one_voucher_per_bill` no stacking.
11. **Voucher engine** — types `welcome_gift|birthday|referral_reward|winback`; benefits `free_item|percent|fixed`; statuses `scheduled|active|redeemed|expired|void` with allowed transitions; effective-status computation; hourly `expire-vouchers` + daily `activate-scheduled`; codes per type `GIFT-/BDAY-/REF-/BACK-XXXX-XXX`; `void` by admin with reason; unique `code`.
12. **Referral** — `/r/[slug]/join/[code]`; 7-char unambiguous referral code per customer; friend must be **new**; **self-referral blocked** (phone + email); **anti-abuse** (device fingerprint + **hashed IP** clustering; flagged → **admin approval queue**; `rejected`; cap); reward `referral_reward` **10%** for `referral_reward_valid_days` **30**; **cap 5 per referrer per 90 days**; **HARD RULE 9: reward issued ONLY after friend's welcome gift is redeemed by staff** (not at signup); +2 h `referral_invite` marketing to redeemed guest; `referral_reward` marketing to referrer; referral friend-gets-welcome-gift; `/me` share + WhatsApp share; admin review `/admin/referrals`.
13. **Birthday** — daily job **09:00 restaurant time**; **day+month only**; eligibility (enabled, has birthday, not already issued this calendar year, account age ≥ `birthday_min_account_age_days` 14); `birthday_lead_days` 7 before; voucher `birthday`, **20% off food**, `max_discount` optional, valid `birthday_valid_days` 7 from birthday; **voucher created regardless of marketing consent; message only with consent** + guards; `birthday_offer` template; once/year unique index; Feb-29 clamped.
14. **Feedback** — `/feedback/[id]`, 1–5 stars, quick tags (`food|service|speed|ambiance|value`, ≤5), optional comment ≤2000, **private to manager**; **+45 min marketing request** if not already given; **low rating 1–2 → manager inbox + optional utility WhatsApp alert (no customer PII)**; **Google review shown to EVERYONE, never gated, never rewarded, never prewritten** (Google Place ID; `google_clicked` tracked only); hard rule 1.
15. **Retention engine** — `scheduled_messages` + `message_log`; per-minute `dispatch-messages` worker; templates (see `docs/WHATSAPP_TEMPLATES.md`); schedules: gift reminders D+5/D+12; +2 h referral invite after redemption; +45 min feedback; 09:00 birthday; referral reward; **winback off by default** (30–45 days); **send guards at send time for EVERY marketing message**: active per-channel marketing consent; **quiet hours 09:00–21:00 restaurant time** (reschedule); **frequency cap 4/30 days** (suppress); **monthly budget** (hold + `monthly_budget_exceeded` alert); locale; **suppression** (opt-out / repeated failures / not on WhatsApp); **idempotency key unique**; transactional (`authentication`/`utility`) skips consent/quiet-hours/cap but still respects suppression; **WhatsApp first, SMS fallback** (`not_on_whatsapp`, delivery failure, `SMS_FALLBACK_ENABLED`); **STOP multilingual opt-out** (`STOP/UNSUBSCRIBE/ARRET/ARRÊT/إيقاف/إلغاء الاشتراك`) revokes marketing consent + suppress + cancels pending + **one** confirmation; `message_log`; admin message center; `Stop offers` quick-reply on marketing templates.
16. **My Wallet `/me`** — signed expiring magic link; own vouchers + QR; referral link + share; **marketing opt-out toggle** (revoke consent + suppress + cancel pending; re-grant); **data export** (`/api/privacy/export`, own data only); **deletion** (`/api/privacy/delete` → **anonymize**: PII removed, consents revoked, chat deleted, scheduled suppressed, `suppressed=true`, `deleted_at`); renew via OTP.
17. **Admin** — `/admin`: tables + **QR/PDF** (`pdfkit`, per-page + 2×2 sheet, en/ar/fr caption; `PUT /api/admin/tables` returns signed URL; `PATCH` rotate `token_version`; `npm run qr`; `genQr`), create/activate tables; **menu CRUD + translations** (`draft|approved`; only approved to customers; **"draft with AI"** `/api/admin/translate`, **human approves**, hard rule 8; **AI can't invent**); **customers** (search, view, **CSV export marketing-consented**, delete-on-request); **vouchers** (overview, search, void+reason); **referrals** (flagged queue, approve/reject); **feedback inbox** + stats; **message center** (templates, logs, budget, **test send**); **analytics** (30-day funnel, per-template delivery, language split, vouchers redeemed, marketing-this-month, **no PII**); **settings** (all section-2 values + branding + Google Place ID + legal; zod-validated); **audit log**; restaurant editing. Staff `/staff` + admin pages require role; admin-only APIs require `admin`.
18. **i18n** — **en/ar/fr**; **Arabic RTL** + Western digits + LTR codes/numbers; **no auto-switch**; language switcher on every page; cookie `tg_locale`; `messages/{en,ar,fr}.json`; `next-intl`; **approved-only translations + English fallback**; legal pages placeholder-for-legal-review; WhatsApp template language per locale; multilingual ack/opt-out keywords.
19. **Retention/privacy/security** — see §6. **Data retention** 24 months after last activity (anonymize + purge events; chat cleanup). **No PII in logs/analytics/staff messages.** Structured JSON logs + correlation id + PII-key stripping. RLS on every table. Signed tokens. Rate limits. zod. No secrets in client. Secure headers. **No full birthdate.** OTP hashed. IPs hashed. `service_role` server-only. Consent records with revocation history + policy version + source. `docs/SECURITY_REVIEW.md`, `docs/COMPLIANCE_CHECKLIST.md`.

### Platform capabilities (also implemented in code)

- **Multi-tenant-shaped single restaurant:** `restaurant_id` on **every** table (shard-ready); single-restaurant loading + cache; `restaurant` slug.
- **Job queue** `job_queue` + `claim_jobs()` `FOR UPDATE SKIP LOCKED`; idempotent + retry w/ exponential backoff + dead-letter; handlers `email`, `photo-resize`, `dispatch-message`; **email enqueued** (+local drain); `photo-resize` via **sharp**; slow jobs off the web tier.
- **Cache** `Cache` + read-through `cached()`; in-memory per-process + **Upstash Redis**; never source of truth; no PII; `invalidate()`.
- **Rate limiting** in-memory + **Upstash Redis** fixed-window; per phone/IP/session; hashed IPs; `429`; fail-open where safe.
- **Read replica** `readReplicaClient()` (`SUPABASE_READ_REPLICA_URL`); reads vs writes; `docs/SCALING.md`.
- **Analytics** no-op + **PostHog** (no PII; whitelisted event names); **events** table (no PII); `audit_log`.
- **Realtime** Supabase Realtime wired for staff board + reliable polling backup; order status API.
- **Mock providers** default — **nothing requires real WhatsApp/SMS/Anthropic/email credentials locally**; shared mock outboxes for inspection.
- **Docker** self-contained image + full **docker-compose** stack (Supabase Postgres + PostgREST + GoTrue + nginx gateway + app + **jobs scheduler**); `web|jobs|all` modes; `ENABLE_JOBS_SCHEDULER`; healthcheck `/api/health`; `docs/DEPLOYMENT.md`.
- **CI** GitHub Actions lint + typecheck + unit + build; E2E scaffold; `npm run test:all`.
- **Security headers** (CSP, `X-Frame-Options DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`); `poweredByHeader:false`; PWA manifest; Next image optimization.
- **Full API** for everything; `docs/` compliance/security/deployment/migration/scaling/pilot/templates.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| **Runtime** | **Node.js 22** targeted (Docker `node:22-alpine`; CI `node-version: 22`; no `engines` pin; uses `node:crypto`, `Intl`, `structuredClone`, `base64url`, `fetch`; runs on modern Node); **Next.js 15.1** App Router; **React 19**; `reactStrictMode` |
| **Language** | **TypeScript 5.7** strict (`noUncheckedIndexedAccess`, `noFallthroughCasesInSwitch`, `noEmit`, `@/*`→`src/*`, `isolatedModules`, ES2022, bundler resolution); **TypeScript-only app code** |
| **UI** | **Tailwind CSS 3.4** + **shadcn-style** `ui/button` (class-variance-authority + clsx + tailwind-merge); **RTL**; **next-intl v3**; Noto Sans Arabic; `next/image`; PWA |
| **Validation** | **zod v3** (env, API bodies, config `ConfigSchema`, admin settings) |
| **Database** | **Supabase Postgres 15**; **`@supabase/supabase-js` v2**; **`@supabase/ssr`**; **RLS**; **Realtime**; **pgcrypto**; **pg_cron + pg_net** (optional); service-role server-only; `SUPABASE_READ_REPLICA_URL` optional |
| **Auth (staff)** | **Supabase Auth (GoTrue)** *or* **PIN** (SHA-256 salt+pin, `staff_users`); HMAC-signed staff token (12 h); role `staff\|admin` |
| **Tokens** | HMAC-SHA256 base64url self-signed tokens: **table**, **wallet link** (exp), **verified-phone proof** (exp 10 min), **staff** (exp 12 h); `timingSafeEqual`; secrets env |
| **AI** | **Anthropic Claude** (`@anthropic-ai/sdk`), server-side, **SSE transport**, **tool use**, **prompt caching** (`cache_control: ephemeral`); mock provider; model `claude-haiku-4-5-20251001` default; hard guardrails |
| **Messaging** | **WhatsApp Business Cloud API** (`/api/webhooks/whatsapp`, `X-Hub-Signature-256`, verify-token challenge; templates en/ar/fr; `STOP`; staff ack); **SMS** generic HTTP; **email Resend**; **mock** providers; templates `docs/WHATSAPP_TEMPLATES.md` |
| **Queue/cache** | **Postgres `job_queue`**; **Upstash Redis** (cache + rate limit); in-memory fallbacks; **sharp** |
| **Analytics** | **PostHog** (no PII) + `events` table; noop fallback |
| **QR/PDF** | **qrcode** (PNG/dataURL); **pdfkit** A4 PDFs; `sharp` |
| **i18n data** | `messages/{en,ar,fr}.json`; DB `*_translations` tables; `menu` translations `draft\|approved` |
| **Testing** | **Vitest 2** (happy-dom, 156+ unit tests incl. `src/**/*.test.ts`); **Playwright 1.49** (mobile iPhone 13, en/ar/fr, `tests/e2e`); `@testing-library` + `@vitest/ui` |
| **Lint/types** | **ESLint 9** flat config + `next/core-web-vitals` + `next/typescript`; `tsc --noEmit` |
| **Deploy** | **Docker** multi-stage (`node:22-alpine`, `tini`, non-root `nextjs`); **docker-compose**; Vercel/any Node host; `docs/DEPLOYMENT.md` |
| **CI** | **GitHub Actions** (`.github/workflows/ci.yml`), Bash/YAML only |
| **Scheduled jobs** | `tsx` CLI `npm run jobs <name>`; `POST /api/jobs/<name>`; **docker jobs-loop**; **pg_cron** SQL (`0003_jobs.sql`); `JOB_SECRET` |
| **Phone** | **libphonenumber-js** E.164 normalization; US default country configurable |
| **QR/token secrets** | env `TABLE_TOKEN_SECRET`, `WALLET_LINK_SECRET`, `SESSION_SECRET`, `OTP_PEPPER`, `IP_HASH_SALT`, `JOB_SECRET` |

---

## 3. How it runs (short version)

```bash
cp .env.example .env.local        # then fill secrets; NOTHING real needed locally (mocks are default)
npm install
# Database: local Supabase (Docker):  supabase start && supabase db reset
#   applies supabase/migrations/0001_init.sql + 0002_rls.sql + 0003_jobs.sql + 0004_job_queue.sql + seed.sql
#   OR set SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY to a cloud project
npm run dev                       # http://localhost:3000
```

**npm scripts** (`package.json`):

| Script | Command | What it does |
|---|---|---|
| `dev` | `next dev` | Dev server (mock providers default; no real WhatsApp/SMS/Anthropic needed) |
| `build` | `next build` | Production build (secure headers; no secrets in client; mocks OK) |
| `start` | `next start` | Serve the production build (`-H 0.0.0.0 -p $PORT` in Docker) |
| `lint` | `next lint` | ESLint |
| `typecheck` | `tsc --noEmit` | Strict TypeScript |
| `test` | `vitest run` | Unit tests (`src/**/*.test.ts`, happy-dom) |
| `test:watch` | `vitest` | Watch mode |
| `test:e2e` | `playwright test` | E2E scaffold (needs seeded local Supabase; mocks; mobile en/ar/fr) |
| `test:all` | `lint && typecheck && test && test:e2e` | Full gate |
| `jobs` | `tsx src/jobs/run-job.ts` | **Background job runner:** `npm run jobs <name>` where name ∈ `queue`, `dispatch-messages`, `order-escalation`, `expire-vouchers`, `activate-scheduled`, `daily-birthday`, `data-retention-cleanup` |
| `qr` | `tsx src/jobs/genQr.ts` | `npm run qr [tableNumber] [outPath]` — generate a signed table QR PNG (`table-qr.png`); needs Supabase env + `TABLE_TOKEN_SECRET` + `NEXT_PUBLIC_APP_URL` |

**Mock vs real providers (env):** `WHATSAPP_PROVIDER=mock|cloud`, `SMS_PROVIDER=mock|http`, `AI_PROVIDER=mock|anthropic`, `EMAIL_PROVIDER=mock|resend`, rate limit in-memory vs `UPSTASH_REDIS_*`, analytics noop vs `POSTHOG_KEY`. Mock providers keep in-process **outboxes**. **Demo data:** restaurant `casa`, 6 tables, ~15 items en/ar/fr, staff `Staff`/`1234`, admin `Admin`/`admin1234` (**change in production**); QR scan URL `/r/casa/t/<signed-token>`.

**Docker:** `docker compose up --build` (all-in-one); app `:3000` (`/api/health`), Supabase gateway `:54321`, Postgres `:54322`; or `docker build -t tablegift . && docker run -p 3000:3000 -e SUPABASE_URL=… -e SUPABASE_ANON_KEY=… -e SUPABASE_SERVICE_ROLE_KEY=… tablegift`; container args `web` (default) | `jobs` | `all`, `ENABLE_JOBS_SCHEDULER=true`, `JOBS_TARGET_URL`, `JOB_SECRET`. Full picture in **`BACKEND_DESIGN.md`** and `docs/DEPLOYMENT.md`, `docs/SCALING.md`.

---

## 4. Architecture at a glance

```
Browser / phone (guest · staff · admin) ──HTTPS──▶ Next.js 15 App Router  (src/app: pages + /api routes; TypeScript only)
        │                                              │
        │  sessionStorage (tg_session/tg_staff/…)      │  server-side only; secrets never in client; service_role server-only
        ▼                                              ▼
   React client components                        src/lib (domain pure logic · gift · orders · vouchers · messaging · staff · providers · db · queue · cache)
                                                        │                    │                                │
                                                        ▼                    ▼                                ▼
                                             Supabase Postgres        Providers (mock→real)          Background jobs
                                             (RLS · Realtime ·        WhatsApp · SMS · Email ·       src/jobs + job_queue
                                              pgcrypto · pg_cron)     Anthropic · PostHog · Upstash  (+ docker jobs-loop
                                                                      · sharp                          / pg_cron scheduler)
```

- **Web tier is stateless.** Correctness lives in Postgres; rate-limit + cache in shared Redis; **jobs run separately**; everything **idempotent**. See `docs/SCALING.md`.
- **Pure domain layer** (`src/lib/domain`, no I/O, unit-tested) vs **I/O layer** (`src/lib/*` services using a `SupabaseClient`; `adminClient()` service-role; `anonClient()`; `readReplicaClient()`).
- **Server-side pricing**; **signed tokens**; **zod**; **RLS**; **no PII in logs/analytics/staff messages**; **mock→real provider factory**.

---

## 5. Complete file inventory

Every file in the repository is listed. (Excludes `node_modules/`, `.next/`, `.git/`.) Generated/gitignored artifacts are marked **[generated]**.

### 5.1 Root

| File | What it is / does |
|---|---|
| `package.json` | **TableGift** v0.1.0, private, `type:module`; npm scripts (§3); **dependencies** (Next 15, React 19, `@anthropic-ai/sdk`, `@supabase/ssr`+`@supabase/supabase-js`, `@upstash/ratelimit`+`@upstash/redis`, `class-variance-authority`, `clsx`, `libphonenumber-js`, `next-intl`, `pdfkit`, `posthog-js`+`posthog-node`, `qrcode`, `resend`, `sharp`, `tailwind-merge`, `zod`); **devDependencies** (Playwright, Testing Library, types, Vitest, `tsx`, TypeScript, ESLint, Tailwind, PostCSS, `@vitest/ui`, happy-dom) |
| `package-lock.json` | Locked dependency tree |
| `Prompt.md` | **Original master build prompt** ("TABLEGIFT… single restaurant"): product, section-2 defaults, features, **10 hard rules (§21)**, **env vars (§22)**; spec sections referenced throughout code comments |
| `README.md` | Overview, features, languages, local setup, Docker, env, providers table, Supabase, **jobs/cron schedule**, WhatsApp, tests, CI, scaling, deployment, project structure, known scope notes |
| `.env.example` | Template for all environment variables (app, Supabase, AI, WhatsApp, SMS, email, Upstash, analytics, **secrets**, orders/staff, locale/time); secrets never committed |
| `.env.local` | Local env values; **gitignored; secrets never committed** (not read/printed here) |
| `.gitignore` | Ignore `node_modules`, `.next`, `.env`, `.env.local`, `.env.*.local`, `dist`, `*.tsbuildinfo`, `.playwright`, `test-results`, `playwright-report`, `.DS_Store` |
| `.dockerignore` | Exclude `node_modules`, `.next`, `.git`, `.github`, `.env*`, `!.env.example`, `.playwright`, `test-results`, `playwright-report`, `coverage`, `dist`, `*.tsbuildinfo`, `.DS_Store`, `Thumbs.db` |
| `Dockerfile` | **Multi-stage** `node:22-alpine`: `deps` (`npm ci`) → `prod-deps` (`npm ci --omit=dev` + `tsx`) → `builder` (`npm run build`, public `NEXT_PUBLIC_*` args) → **`runner`** (self-contained; `tini`; `curl`; `postgresql16-client`; non-root `nextjs`; copies `.next`, `public`, `messages`, `src`, `supabase`, `docker`, `tsconfig`, `next.config.mjs`, `.env.example`; `sed` CRLF; `EXPOSE 3000`; **healthcheck `/api/health`**; `ENTRYPOINT tini → docker/entrypoint.sh`; `CMD ["web"]`; modes `web`/`jobs`/`all`; `ENABLE_JOBS_SCHEDULER`) |
| `docker-compose.yml` | Full stack: **`db`** (supabase/postgres 15.1, `pg_isready`, migrations+seed mounted, init script), **`rest`** (PostgREST v12), **`auth`** (GoTrue v2.164), **`gateway`** (nginx `:54321`, `/rest/v1`, `/auth/v1`, `/health`), **`app`** (`:3000`, `SUPABASE_URL=http://gateway:54321`, keys, providers, secrets; `service_healthy` deps), **`jobs`** (`command:["jobs"]`, `JOBS_TARGET_URL`, `JOB_SECRET`, `RESTAURANT_TIMEZONE`); `pgdata` volume; default demo keys (**change in production**) |
| `next.config.mjs` | next-intl plugin (`./src/i18n/request.ts`); `reactStrictMode`; `poweredByHeader:false`; remote image patterns; **security headers** for all routes (CSP, `X-Content-Type-Options`, `X-Frame-Options DENY`, `Referrer-Policy`, `Permissions-Policy`; `frame-ancestors 'none'`); `next/image` |
| `next-env.d.ts` | **[generated]** by Next.js TypeScript types |
| `tsconfig.json` | strict TS, ES2022, DOM, `noEmit`, `noUncheckedIndexedAccess`, `noFallthroughCasesInSwitch`, `esModuleInterop`, `moduleResolution:bundler`, `resolveJsonModule`, `isolatedModules`, `jsx:preserve`, `@/*`→`src/*`, Next plugin, `incremental`, include `next-env.d.ts`, `**/*.ts(x)`, `.next/types`, exclude `node_modules`, `supabase`, `.next`, `dist`, `tests` |
| `tsconfig.tsbuildinfo` | **[generated]** incremental build info; gitignored |
| `eslint.config.mjs` | ESLint 9 **flat config** + `FlatCompat`, `next/core-web-vitals`, `next/typescript`; rules `@typescript-eslint/no-explicit-any` warn, `no-unused-vars` warn (`^_`); `no-console` off; ignore `node_modules`, `.next`, `dist`, `supabase`, `public`, `*.config.*` |
| `postcss.config.mjs` | Tailwind + autoprefixer plugins |
| `tailwind.config.ts` | content `src/**`; `darkMode:["class"]`; theme colors via **HSL CSS vars** (`--background`, `--primary`, `--destructive`, `--card`, …); `borderRadius` from `--radius`; **min 44 px tap** (`min-h/min-w-tap`); container |
| `vitest.config.ts` | Vitest: `happy-dom`, globals, include `src/**/*.test.ts(x)`, exclude `node_modules`/`.next`, alias `@`→`src` |
| `playwright.config.ts` | Playwright: `tests/e2e`, 60 s timeout, `retries:1`, mobile **iPhone 13**, `baseURL NEXT_PUBLIC_APP_URL`, **projects en/ar/fr**, `webServer npm run dev`, `fullyParallel:false` |
| `table-qr.png` | Sample generated table QR PNG (from `npm run qr`); **not used at runtime** |
| `scripts/` | **Empty directory** (no scripts; jobs live in `src/jobs`, Docker shell scripts in `docker/`) |

### 5.2 `.github/`

| File | What it does |
|---|---|
| `.github/workflows/ci.yml` | **CI** on push `main` + PRs. Job `verify` (Node 22, `npm ci`, `lint`, `typecheck`, `test`, `build` with mock providers + `NEXT_PUBLIC_APP_URL`); job `e2e` (needs `verify`; `supabase/postgres` service; Playwright chromium install; **E2E scaffolded**, enable `supabase start && supabase db reset && npm run test:e2e`); Bash/YAML only |

### 5.3 `docker/`

| File | What it does |
|---|---|
| `docker/entrypoint.sh` | `web` → `next start` (+ jobs-loop if `ENABLE_JOBS_SCHEDULER=true`); `jobs` → jobs-loop; `all` → both; `*` → `exec "$@"` |
| `docker/jobs-loop.sh` | **Scheduler loop:** wait for `/api/health`, then every **60 s**: `dispatch-messages` + `order-escalation` every tick; `expire-vouchers` every 60th tick (**hourly**); `activate-scheduled` + `data-retention-cleanup` once per **UTC day**; `daily-birthday` when local (`RESTAURANT_TIMEZONE`) hour **≥ 09:00** once per local day; `POST /api/jobs/<name>` with `Authorization: Bearer $JOB_SECRET` to `JOBS_TARGET_URL`; failures logged, loop continues |
| `docker/db/zz-init-tablegift.sh` | First-boot Postgres init: set `authenticator`/`supabase_auth_admin` passwords; apply `0001_init.sql`, `0002_rls.sql`, `seed.sql`; **grants** (`anon`, `authenticated`, `service_role`, `postgres`); **note:** the Compose file applies only 0001+0002+seed via this script (`0003`/`0004` are separate migrations; use `supabase db reset` for the full set) |
| `docker/nginx/supabase.conf` | nginx gateway `:54321`: `/health`, `/rest/v1/*`→PostgREST `:3000`, `/auth/v1/*`→GoTrue `:9999`, forwarded headers, DNS resolver, `client_max_body_size` |

### 5.4 `docs/`

| File | What it documents |
|---|---|
| `docs/DEPLOYMENT.md` | Supabase migrations + seed + RLS + Realtime; app build/start + secure headers; **providers mock→real**; **WhatsApp onboarding**; **jobs/cron schedule**; backups; CI |
| `docs/MIGRATION_PLAN.md` | Ordered migrations `0001`→`0003` (+`0004` noted) + seed; QR token notes; migration note |
| `docs/SCALING.md` | **Backend scaling & reliability**: one-server → separate DB → LB + **horizontal scaling** (stateless); **cache** (`InMemory`/`Upstash`, read-through, no PII); **queue + worker** (`claim_jobs SKIP LOCKED`, idempotency, retry, dead-letter); **CDN** + `next/image` + `photo-resize`; **read replicas** + **shards** (`restaurant_id`); **rate limiting**; **indexing**; **idempotency**; **observability**; what is code vs deployment |
| `docs/SECURITY_REVIEW.md` | Section-16 checklist: HTTPS/headers/secrets; signed+revocable tokens; session binding; duplicate-order guard; rate limits; zod; server re-pricing; **webhook signature**; **OTP hashed, never logged**; **RLS**; **consent + revocation**; privacy/export/delete; retention; no unapproved translations; **AI boundaries**; referral anti-abuse; structured no-PII logging; idempotent jobs |
| `docs/COMPLIANCE_CHECKLIST.md` | Owner checklist (**not legal advice**): data protection (service vs marketing consent; retention; export/delete; no PII; birthday day+month; minors; DPAs); **WhatsApp Business** (opt-in; template approval en/ar/fr + native review; no line breaks; opt-out STOP; quiet hours; freq cap; budget; webhook security; no staff PII); **Google reviews** (never gate/reward/prefill); **AI** (server-side; untrusted; no changes; session limits; allergen); **machine translations** (draft→human-approve); operational (HTTPS; RLS; backups; pilot) |
| `docs/WHATSAPP_TEMPLATES.md` | WhatsApp template catalog (11): key, category, languages, variables, trigger, Stop-offers, `draft→submitted→approved`; **no line breaks in variables**; transactional free of promo; native AR/FR review; **send guards** list |
| `docs/PILOT_CHECKLIST.md` | **Pilot** (3–5 tables, 2 weeks): QR printing/scan, staff numbers, `staff_new_order`+ack+escalation, redemption, welcome-gift E2E, referral reward, marketing-off/STOP/quiet-hours/cap/budget, feedback+Google, analytics/messages/logs; **Rollout**: compliance, real providers + approved templates + secure webhook, secrets/HTTPS/RLS/backups, legal, Google Place ID, expand tables |
| (all `docs/*.md`) | Referenced from code comments as spec pointers; `docs/SCALING.md` + `docs/SECURITY_REVIEW.md` summarized in `README.md` |

### 5.5 `messages/`

| File | What it is |
|---|---|
| `messages/en.json` | English **next-intl** catalog (namespaces: `common`, `home`, `gift`, `menu`, `order`, `feedback`, `wallet`, `voucher`, `legal`); **English fallback** |
| `messages/ar.json` | Arabic catalog (**RTL**, Western digits, LTR codes/numbers); **native review before production**; machine drafts require human approval (hard rule 8) |
| `messages/fr.json` | French catalog; **native review before production** |

### 5.6 `public/`

| File | What it is |
|---|---|
| `public/icon.svg` | App icon (PWA + favicon) |
| `public/manifest.webmanifest` | **PWA manifest**: TableGift, standalone, `start_url:/`, theme `#c2410c`, icon `/icon.svg`; apple-web-app metadata in `src/app/layout.tsx` |

### 5.7 Frontend — `src/app` (Next.js App Router)

Root:

| File | What it renders |
|---|---|
| `src/app/layout.tsx` | Root layout: `lang` + `dir` (**RTL for `ar`**), next-intl provider, Noto Sans Arabic, metadata + viewport (theme `#c2410c`, `maximumScale 5`), PWA; `globals.css` |
| `src/app/page.tsx` | **Home** (server component, `force-dynamic`): hero, 3 steps, **live signed table QRs** (`loadTableQrs`, `signTableToken`, `qrcode`, per-table picker `HomeQrShowcase`), staff/admin/privacy links; `LanguageSwitcher`; safe fallbacks without DB |
| `src/app/globals.css` | Tailwind layers; **HSL CSS variables** theme; RTL Arabic font; **`.ltr-num`** (LTR isolate for codes/numbers); **44 px min tap**; focus ring; WCAG |

Customer pages:

| File | Route | What it renders |
|---|---|---|
| `src/app/r/[slug]/t/[token]/page.tsx` | `/r/[slug]/t/[token]` | **QR landing**: `POST /api/session`; invalid → "Please ask your waiter for help"; **Yes → /gift**, **Maybe later → /menu** (not blocked); referral `?ref` + `tg_referral` session/cookie; stores `tg_session` |
| `src/app/r/[slug]/join/[code]/page.tsx` | `/r/[slug]/join/[code]` | **Referral landing**: stash code (`tg_referral` session + cookie); prompt to scan table QR; normal consent+OTP afterwards |
| `src/app/gift/page.tsx` | `/gift` | **Claim wizard** `form → otp → done`; client + server zod; `/api/gift/start`, `/api/gift/verify-otp`, `/api/gift/claim`; `autoComplete=one-time-code`; SMS fallback; **required terms unticked / marketing unticked**; birthday day+month; gift code + QR + wallet; referral; `tg_wallet` |
| `src/app/menu/page.tsx` | `/menu` | Suspense wrapper for `MenuClient` |
| `src/app/order/[id]/page.tsx` | `/order/[id]` | **Live order status** `kitchenView`; **3 s polling** `/api/orders/[id]`; `aria-live`; link to feedback |
| `src/app/feedback/[id]/page.tsx` | `/feedback/[id]` | **Feedback**: 1–5 + tags + comment + **private manager** + **Google always** (not gated/rewarded; no prefill); `/api/feedback`, `/api/feedback/google-clicked` |
| `src/app/me/page.tsx` | `/me` | **My Wallet**: signed link `?token`; vouchers + QR; referral + WhatsApp share; **opt-out**; **export/delete**; renew-via-OTP message; `LanguageSwitcher` |
| `src/app/privacy/page.tsx` | `/privacy` | Privacy page (next-intl `legal.*`; **placeholder for legal review**) |
| `src/app/terms/page.tsx` | `/terms` | Terms page (next-intl `legal.*`; **placeholder for legal review**) |

Staff pages (`/staff/*`):

| File | Route | What it renders |
|---|---|---|
| `src/app/staff/page.tsx` | `/staff` | Redirect → `/staff/board` |
| `src/app/staff/login/page.tsx` | `/staff/login` | PIN login (`/api/staff/login`); `tg_staff` token; admin → `/admin`, staff → `/staff/board` |
| `src/app/staff/board/page.tsx` | `/staff/board` | **Order board**: `/api/staff/orders`, **2.5 s polling** + Realtime note, **sound** on new order, filters, `OrderCard`, status actions; Redeem link |
| `src/app/staff/redeem/page.tsx` | `/staff/redeem` | **Redemption**: code input + check (`GET /api/staff/redeem`), preview, bill total/ref, **redeem** (`POST`); one-voucher-per-bill; camera QR note + code entry |

Admin pages (`/admin/*`, admin role; token `tg_staff`):

| File | Route | What it renders |
|---|---|---|
| `src/app/admin/page.tsx` | `/admin` | **Admin dashboard** hub linking all areas |
| `src/app/admin/tables/page.tsx` | `/admin/tables` | **Tables & QR**: list, **signed QRs** (`PUT /api/admin/tables`), add table, **rotate token** (`PATCH`), **PDF download** per-page/sheet (`/api/admin/qr-pdf`), copy URL, open, unauthorized view |
| `src/app/admin/menu/page.tsx` | `/admin/menu` | Menu view; CRUD via `/api/admin/menu-item`; **translations draft→approved**; **"Draft translation with AI"** `/api/admin/translate`; only approved shown to customers (minimal JSON view over full API) |
| `src/app/admin/customers/page.tsx` | `/admin/customers` | Customers; **CSV export (marketing-consented only)** `/api/admin/customers?format=csv&marketingOnly=1` (minimal view) |
| `src/app/admin/vouchers/page.tsx` | `/admin/vouchers` | Vouchers (minimal view over `/api/admin/vouchers`) |
| `src/app/admin/referrals/page.tsx` | `/admin/referrals` | **Referral review queue** (minimal view; approve/reject via API) |
| `src/app/admin/feedback/page.tsx` | `/admin/feedback` | **Feedback inbox** (minimal view; private + Google stats) |
| `src/app/admin/messages/page.tsx` | `/admin/messages` | **Message center** (minimal view; templates/logs/budget/test send) |
| `src/app/admin/analytics/page.tsx` | `/admin/analytics` | **Analytics (no PII)**: 30-day funnel, language split, vouchers redeemed, marketing this month, per-template stats |
| `src/app/admin/settings/page.tsx` | `/admin/settings` | **Settings**: JSON `config` + name/timezone/currency/Google Place ID; all section-2 values; `/api/admin/settings` |
| `src/app/admin/audit/page.tsx` | `/admin/audit` | **Audit log** viewer (minimal view) |

### 5.8 Backend API routes — `src/app/api` (TypeScript `route.ts`, Next.js App Router; all **server-only**; zod; `src/lib/http` JSON; `service_role`)

**Public / customer** (no staff auth; session + signed-token checks; rate-limited):

| Route | Methods | What it does |
|---|---|---|
| `src/app/api/session/route.ts` | POST | **`/api/session`**: verify signed table token + slug + `token_version` + active table; create `sessions` row; pick locale; hash IP; `scan` event; return `ValidatedSession`; invalid → `invalid_or_revoked_token` |
| `src/app/api/menu/route.ts` | GET | **`/api/menu`**: restaurant + active categories + items + translations; **approved-only**; localize; prices; `locale`; `slug`; `google_review_url`; `allergen_disclaimer_key`; restaurant cache 30 s |
| `src/app/api/gift/start/route.ts` | POST | **OTP start**: validate session; rate limits; `startOtp`; channel `whatsapp\|sms`; `cooldown` 429; never logs code |
| `src/app/api/gift/verify-otp/route.ts` | POST | **OTP verify**: `verifyOtpCode`; returns `verifiedToken`; increments attempts on invalid; `consumed_at`; `otp_verified` event |
| `src/app/api/gift/claim/route.ts` | POST | **Claim**: validate session + `verifiedToken` (proof bound to phone + restaurant); rate limit; `claimCustomer`; zod; `acceptTerms` required; `marketingConsent` default false; referral; `policyVersion 1.0`; hashed IP; `source qr_claim` |
| `src/app/api/chat/route.ts` | POST | **`/api/chat` AI**: validate session; rate limit session 30/60 s + IP 60/60 s; `runChat`; **SSE** `data:` events `reply`, `cart`, `order_submitted`, `limit_reached`, `fallback`, `done`; `text/event-stream`; `confirmed`; `chat_started`; `no_active_session`; AI-down → server error, classic menu still works |
| `src/app/api/orders/route.ts` | POST | **`/api/orders`**: validate session; rate limit 10/300 s; `createOrder`; `ORDER_DELIVERY`; **client prices ignored**; `idempotencyKey` ≤100; `hasAllergy`; notes; no `no_active_session` |
| `src/app/api/orders/[id]/route.ts` | GET | **Public-safe order status** (no PII): `id,number,status,needs_attention,acknowledged_at,subtotal`; `order_notifications` → `deliveredOrBoardAck` |
| `src/app/api/feedback/route.ts` | POST | **Feedback**: `orderId`/`sessionId`; rating 1–5; tags; comment; `private_to_manager`; `feedback_submitted`; **low rating → manager inbox + optional utility WA (no PII)**; returns id |
| `src/app/api/feedback/google-clicked/route.ts` | POST | **`google_clicked`** tracking; sets `feedback.google_clicked`; **no gating/rewards/text**; always `ok` |
| `src/app/api/wallet/route.ts` | GET, POST | **`/api/wallet`**: verify wallet link; own customer + vouchers (scheduled/active) + consents + restaurant; `marketingConsent`; referral URL; `wallet_opened`; `renewPath`; **POST re-signs fresh token**; `WALLET_LINK_SECRET` |
| `src/app/api/wallet/opt-out/route.ts` | POST | **Marketing opt-out toggle**: revoke marketing consent + `suppressed` + cancel pending marketing + `opt_out`; re-grant on un-opt-out; service consent kept |
| `src/app/api/privacy/export/route.ts` | GET | **Data export**: wallet-link auth; own `customers`, `consents`, `vouchers`, `orders`, `feedback`, `referrals`, `message_log`; `exported_at` |
| `src/app/api/privacy/delete/route.ts` | POST | **Deletion**: wallet-link auth; `anonymizeCustomer`; `privacy_delete` event |
| `src/app/api/locale/route.ts` | POST | **Language**: set `tg_locale` cookie (1 y, lax); no auto-switch |
| `src/app/api/health/route.ts` | GET | **`/api/health`**: `{ok:true, service:"tablegift"}`; `force-dynamic`; Docker healthcheck; jobs-loop readiness |

**Staff** (`requireStaff`, `staff|admin`; signed token or Supabase Auth; restaurant-scoped):

| Route | Methods | What it does |
|---|---|---|
| `src/app/api/staff/login/route.ts` | POST | **PIN login**; rate limit 5/300 s; `loginWithPin`; `signStaffToken` (12 h); `principal` |
| `src/app/api/staff/orders/route.ts` | GET | **Board list** (200) + `tables`, `order_items`; restaurant-scoped; Realtime backup |
| `src/app/api/staff/orders/[id]/status/route.ts` | POST | **Status**: `acknowledged\|preparing\|served\|cancelled`; `acknowledged_at`, clear `needs_attention`; `order_notifications` ack; `order_acknowledged`; **audit** `order.status`; restaurant-scoped |
| `src/app/api/staff/redeem/route.ts` | GET, POST | **Redemption**: `GET` preview (customer first name + offer + validity + rules, not redeemed); `POST` `redeemVoucher`; `code`, `billTotalMinor`, `billRef`; `oneVoucherPerBill` from config; `message_key` i18n; **staff-only**; **hard rule: redemption staff only** |

**Admin** (`requireStaff(..., "admin")`, restaurant-scoped; **audit_log** on changes):

| Route | Methods | What it does |
|---|---|---|
| `src/app/api/admin/tables/route.ts` | GET, POST, PUT, PATCH | **Tables + QR**: list; add; `PUT` generate **signed QR token + URL**; `PATCH` **rotate `token_version`** + `active`; audit `table.rotate_token` |
| `src/app/api/admin/qr-pdf/route.ts` | GET | **Printable PDF** `application/pdf`; `mode=per-page\|sheet` (2×2); **pdfkit** + **qrcode**; `SCAN_TEXT` en/ar/fr; active tables; `Content-Disposition` |
| `src/app/api/admin/menu-item/route.ts` | POST, PATCH, DELETE | **Menu CRUD**: zod; insert/update; `PATCH` `available`+`sort_order`; `DELETE`; restaurant-scoped; audit `menu.create/update/delete`; price int ≥0; kind |
| `src/app/api/admin/translate/route.ts` | POST | **"Draft translation with AI"**: Anthropic; **always `status:'draft'`**; `target_locales`; `kind`; **human approves**; hard rule 8; never invent |
| `src/app/api/admin/settings/route.ts` | GET, PUT | **Settings**: restaurant + `config`; `ConfigSchema` merge + validate; `name`, `timezone`, `currency`, `google_place_id`, `branding`, `privacy_policy`, `terms`; audit `settings.update` |
| `src/app/api/admin/customers/route.ts` | GET, DELETE | **Customers**: search; `marketingOnly`; **CSV** (`format=csv`; header `name,phone_e164,email,locale,referral_code`; CSV-escaping); `DELETE` → **anonymize**; audit `customer.delete`; restaurant-scoped |
| `src/app/api/admin/vouchers/route.ts` | GET, PATCH | **Vouchers**: list 200 / search code; `PATCH` **void + reason**; cannot void redeemed; audit `voucher.void` |
| `src/app/api/admin/referrals/route.ts` | GET, POST | **Referrals**: list; `approve` → `adminApproveReferral`; `reject` + reason; audit `referral.reject`; admin queue |
| `src/app/api/admin/feedback/route.ts` | GET | **Feedback inbox** + stats (`total`, `google_clicked`, `low_rating`); staff+admin |
| `src/app/api/admin/messages/route.ts` | GET, POST | **Message center**: `TEMPLATES`, `message_log`, config; **test send**; `message_log`; restaurant-scoped |
| `src/app/api/admin/analytics/route.ts` | GET | **Analytics (no PII)**: 30-day `events` funnel; per-template sent/delivered/read/failed; `langSplit`; `vouchersRedeemed30d`; `monthlyMarketingThisMonth` |
| `src/app/api/admin/audit/route.ts` | GET | **Audit log** list; admin |

**Jobs** (scheduler/ops):

| Route | Methods | What it does |
|---|---|---|
| `src/app/api/jobs/[name]/route.ts` | POST | **Protected job trigger**: `Authorization: Bearer JOB_SECRET`; `JOBS` map `dispatch-messages`, `order-escalation`, `expire-vouchers`, `activate-scheduled`, `daily-birthday`, `data-retention-cleanup`; **idempotent**; `unknown_job`; used by **pg_cron** / **docker jobs-loop** / external scheduler; returns `{ok, job, result}` |

**Webhooks** (provider):

| Route | Methods | What it does |
|---|---|---|
| `src/app/api/webhooks/whatsapp/route.ts` | GET, POST | **Meta WhatsApp webhook**: `GET` verify-token challenge (`hub.*`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`); `POST` **raw-body `X-Hub-Signature-256`** HMAC (`WHATSAPP_APP_SECRET`; required when secret set); always **200** after processing (mock mode skips signature); **status updates** (`sent/delivered/read/failed` → `message_log`, `order_notifications`; `delivered_at/read_at`); **inbound** dedupe by `provider_message_id`; **staff ack** `OK n/تم n/REÇU n`; **customer opt-out** STOP multilingual → revoke + suppress + cancel + **one** confirmation (SMS fallback); `order_acknowledged`/`opt_out` events; `restaurant` unaffected |

### 5.9 Frontend components — `src/components/`

| File | What it does |
|---|---|
| `src/components/AppShell.tsx` | Shell: max-w-md, sticky header (TG + app name + `LanguageSwitcher`), **allergen disclaimer footer** (optional); RTL |
| `src/components/MenuClient.tsx` | **Menu + cart + checkout**: tabs `menu\|ai`; `/api/menu`; category filter; item cards + photos + allergens + **server-price display**; cart +/-; **sticky cart**; **`POST /api/orders`** with deterministic `idempotencyKey`; navigates to `/order/[id]`; claim-later banner; `AiChat`; client-side display only — **server re-prices** |
| `src/components/AiChat.tsx` | **AI chat UI**: history; SSE reading; `fallback` message; `aria-live`; `onAddCart`; allergen note; `sessionId` |
| `src/components/QrCode.tsx` | **QR rendering** client: `qrcode` → dataURL; sizes; dark/light; placeholder; `alt` |
| `src/components/LanguageSwitcher.tsx` | **en/ar/fr** switcher on every page; `POST /api/locale`; `router.refresh`; `aria-current`; 44 px |
| `src/components/HomeQrShowcase.tsx` | **Home QR showcase**: per-table picker, QR dataURL, open table link; `TableQrEntry` |
| `src/components/staff/OrderCard.tsx` | **Staff order card**: number, table, status, **allergy**, `needs_attention`, items + notes, actions `acknowledged/preparing/served/cancelled`; `BoardOrder` type |
| `src/components/ui/button.tsx` | **shadcn-style `Button`**: variants `default/destructive/outline/secondary/ghost/link`, sizes `default/sm/lg/icon`, `forwardRef`, `cn`, **44 px tap** |
| `src/components/ui/` | `button.tsx` (only component shipped) |

### 5.10 `src/i18n/`

| File | What it does |
|---|---|
| `src/i18n/request.ts` | **next-intl `getRequestConfig`**: read `tg_locale` cookie; `pickLocale`; load `messages/<locale>.json`; `LOCALE_COOKIE="tg_locale"`; `supportedLocales()`; exports `isLocale` |

### 5.11 Background jobs — `src/jobs/`

| File | What it does |
|---|---|
| `src/jobs/run-job.ts` | **CLI runner** (`tsx`); `npm run jobs <name>`; `JOBS` map incl. **`queue`** (register handlers + `processJobQueue` `limit:25`); prints JSON result; `now` injectable |
| `src/jobs/dispatchMessages.ts` | `runDispatchMessages` — `dispatchDueMessages` (`buildDispatchDeps`); **every minute** |
| `src/jobs/orderEscalation.ts` | `runOrderEscalation` — unacknowledged `new` orders; `order_ack_timeout_seconds` (90); **resend + alert 2nd number + `needs_attention` + `order_escalated`**; staff numbers; **every minute** |
| `src/jobs/expireVouchers.ts` | `runExpireVouchers` (**hourly**; `scheduled\|active`→`expired`; audit `voucher.expire`) + `runActivateScheduledVouchers` (**daily**; `scheduled`→`active` when `valid_from ≤ now < expires_at`) |
| `src/jobs/dailyBirthday.ts` | `runDailyBirthday` — **09:00 local**; per restaurant; eligibility; **once/year**; voucher `birthday` 20%; `birthday_offer` if consent; `source_ref birthday:YYYY`; audit; `formatMoney`; Feb-29 clamp |
| `src/jobs/dataRetentionCleanup.ts` | `runDataRetentionCleanup` (**daily**) — anonymize customers inactive > `data_retention_months_after_last_activity` (24 mo); revoke consents; delete chat; suppress scheduled; purge `events` >24 mo; `anonymizeCustomer` **shared with `/api/privacy/delete` + admin** |
| `src/jobs/genQr.ts` | **`npm run qr`** — signed table QR PNG generator (`qrcode`); `TABLE_TOKEN_SECRET`; `NEXT_PUBLIC_APP_URL`; `scanUrl /r/<slug>/t/<token>`; `table-qr.png` |

### 5.12 Backend library — `src/lib/`

**Root:**

| File | What it does |
|---|---|
| `src/lib/env.ts` | **Server-only env**; **zod-validated at boot**; **fail loudly in production**, lenient in dev; cached `env()`; `staffWhatsappNumbers()` (comma, ≤3); `NODE_ENV`, `NEXT_PUBLIC_APP_URL`, Supabase, AI, WhatsApp, SMS, email, Upstash, PostHog, **5 secrets** (`TABLE_TOKEN_SECRET`, `WALLET_LINK_SECRET`, `OTP_PEPPER`, `IP_HASH_SALT`, `SESSION_SECRET`), `ORDER_DELIVERY`, `STAFF_WHATSAPP_NUMBERS`, `RESTAURANT_TIMEZONE`, `JOB_SECRET`, `SMS_FALLBACK_ENABLED`, `ORDER_*`; dev defaults `*-change-me`; **secrets never sent to client** |
| `src/lib/http.ts` | `NextResponse` helpers: `json`, `badRequest` 400, `unauthorized` 401, `forbidden` 403, `notFound` 404, `tooMany` 429, `serverError` 500, `zodError` **422** `validation_error` |
| `src/lib/logging.ts` | **Structured JSON logs**; **PII-key stripping** (`name,email,phone,phone_e164,customer_id,ip,comment,code,otp,bill_ref,address,birthday,full_name,token,password,secret`); levels; `logger`; `correlationId` (`x-correlation-id`/`x-request-id`); **no PII, no OTP, no secrets** |
| `src/lib/cache.ts` | **`Cache`**; `InMemoryCache` (TTL); `UpstashCache` (REST `GET/SET EX/DEL`, `cache:`); `cache()`; read-through `cached(key,ttl,loader)` (cache-down→DB); `invalidate()`; **never source of truth; no PII**; `SUPABASE_READ_REPLICA_URL` separate; restaurant cached 30 s |
| `src/lib/queue.ts` | **`job_queue`**; `enqueue` (**unique `idempotency_key`; 23505→ok**); `processJobQueue` (**`claim_jobs()` SKIP LOCKED**; handlers; **retry + exponential backoff** `2^n·5s ≤300`; **dead-letter** `dead`; `no_handler`); `registerJobHandler`; `JobType email\|photo-resize\|dispatch-message\|retention\|custom`; `service_role` only; no PII |
| `src/lib/session.ts` | **Signed-table-token validation + sessions**: `createSessionFromToken` (`verifyTableToken` + slug + restaurant match + `isTableTokenCurrent` + insert `sessions`; `device_fingerprint`; `scan`); `validateSession` (**ordering requires active session + active table**); `ValidatedSession` |
| `src/lib/staff/auth.ts` | **Staff auth**: `hashPin` (sha256 salt+pin); `signStaffToken`/`verifyStaffToken` (**HMAC; `timingSafeEqual`; 12 h**); `loginWithPin` (`staff_users`, `active`); `requireStaff` (signed token **or** **Supabase Auth `auth.getUser` + `staff_users.auth_user_id`**; `roleRank staff=1 admin=2`); `StaffRole`; `StaffPrincipal` |
| `src/lib/utils.ts` | `cn()` class merge (`clsx` + `tailwind-merge`) |

**`src/lib/domain/` — pure, no-I/O, unit-tested domain logic** (each `X.ts` + `X.test.ts` where tested):

| File | What it does |
|---|---|
| `types.ts` | Core types: `Locale en/ar/fr` + `LOCALES` + `DEFAULT_LOCALE` + `RTL_LOCALES`; `Translation draft\|approved`; `VoucherType`, `VoucherBenefitType`, `VoucherStatus`, `VoucherRules`, `Voucher`; `Consent service\|marketing` + `whatsapp\|sms\|email`; `MessageCategory authentication\|utility\|marketing`; `MessageChannel`; `MessageStatus scheduled\|queued\|sent\|delivered\|read\|failed\|held\|suppressed`; `ScheduledMessage`; `OrderStatus new\|acknowledged\|preparing\|served\|cancelled`; `OrderNotificationStatus`; `Order`; `OrderItem`; **money minor units**; `CartLine`/`PricedLine`/`PricedCart`; `MenuItem`/`MenuCategory`; **`AiToolName`** (`search_menu,get_item,add_to_cart,remove_from_cart,view_cart,submit_order,get_my_offers`) |
| `config.ts` | **`DEFAULT_CONFIG`** (§2; see §7) + **zod `ConfigSchema`**; `resolveConfig` (deep-merge stored + defaults; safe-parse; fallback); `AppConfig` |
| `voucher.ts` | **Voucher engine pure rules**: allowed status **transitions**; `effectiveStatus`; `checkRedeemable` (`not_found,void,already_redeemed,expired,not_yet_valid,wrong_restaurant,one_per_bill_conflict`); `normalizeVoucherCode`; **welcome gift timing** (`welcomeGiftTiming`, next-local-midnight + delay; expires issue+N days; **restaurant tz**); **one active/scheduled welcome per phone+email** (`hasExistingWelcomeGift`); `welcomeGiftAlreadyConsumed`; **birthday eligibility** (`birthdayEligibility`, `birthdayCalendarYear`, `minAccountAge`, `alreadyIssuedThisYear`, `marketingConsent` only gates announcement); **referral anti-abuse** (`referralAntiAbuse` self-referral phone/email block; new-only; device/IP cluster flag; `pending_admin_approval`; `admin_approved`); `canIssueReferralReward` (**hard rule 9**; cap 90-day; `friendGiftRedeemed`; `already_rewarded`; `rejected`); `voucherPrefixFor`; `isVoucherRules` |
| `pricing.ts` | **Server-side pricing; never trust client/AI**: `priceCart` (reject `no_items`, `invalid_quantity` 1–99, `unknown_item`, `unavailable`; localized name snapshot; `unit_price_snapshot`; `kind`; integer minor units); `mergeCartLines`; `PricingError`; `CartLine` |
| `orders.ts` | Order `OrderStatus`; **multilingual ack keywords `OK/تم/REÇU/RECU`**; `parseAcknowledgement` (`OK n`,`OKn`,…); **`evaluateEscalation`** (90 s; resend + alert 2nd + `needs_attention` + `showGuestFallback`; `alreadyEscalated`); `kitchenView` (`sending\|sent_to_kitchen\|confirmed\|served\|please_call_waiter`) |
| `messaging.ts` | **Retention send guards**: `SendDecision send\|reschedule\|hold\|suppress`; `evaluateSendGuards` (**transactional `authentication\|utility` skips consent/quiet/cap but not suppression**; **marketing**: active per-channel consent; **quiet hours** reschedule `nextQuietHoursWindow`; **frequency cap 4/30d** suppress; **monthly budget** hold; **WhatsApp first + SMS fallback** `not_on_whatsapp`,`hasSmsConsentIfMarketing`); `hasActiveMarketingConsent`; **`OPT_OUT_KEYWORDS`** multilingual `STOP/UNSUBSCRIBE/ARRET/ARRÊT/إيقاف/إلغاء الاشتراك`; `isOptOutKeyword`; `FREQUENCY_WINDOW_DAYS=30`; hard rule 2 |
| `retention.ts` | **Scheduling pure**: `ScheduleItem`; `giftReminderSchedules` (**D+5/D+12**; skip after expiry; `gift_reminder_1/2`; idempotency `gift_reminder:voucher:days`); `shouldCancelGiftReminder`; `giftRedeemedSchedules` (**+2h `referral_invite`**); `feedbackSchedule` (**+45m `feedback_request`**; skip `alreadyGiven`); `birthdaySchedule` (**09:00 local `birthday_offer`**); `birthdayIssuanceAt` (**`birthday_lead_days`**); `referralRewardSchedule`; `winbackSchedule` (30–45d; `winback_enabled=false`); `AppConfigLike` |
| `otp.ts` | **OTP pure**: `generateOtp` (**crypto-random digits**); `hashOtp` **SHA-256 `salt:code:pepper`**; `verifyOtpHash` **`timingSafeEqual`**; `verifyOtp` (`not_found/consumed/max_attempts(3)/expired(5m)/invalid`); `canResendOtp` (**30 s cooldown**); `OtpRecord`; **never logged** |
| `phone.ts` | **E.164** normalization (**libphonenumber-js**; `defaultCountry` US; `isValid`); `normalizeEmail`; `NormalizedPhone` |
| `phoneVerification.ts` | **Short-lived signed proof** of OTP-verified phone: `signVerifiedPhone`/`verifyVerifiedPhone` (**HMAC; `SESSION_SECRET`; 600 s**; phone + restaurant; **claim requires it**; phone must match submitted) |
| `tableToken.ts` | **Signed table tokens**: `signTableToken`/`verifyTableToken` (**HMAC-SHA256 base64url**; `timingSafeEqual`; `TABLE_TOKEN_SECRET`); `TableTokenPayload`; `isTableTokenCurrent` (**active + `token_version` match + restaurant match + table match; revocation**); **no expiry; `issued_at` audit** |
| `walletLink.ts` | **Signed expiring wallet magic link**: `signWalletLink`/`verifyWalletLink` (**HMAC; `WALLET_LINK_SECRET`; `exp` epoch; 30-day TTL default**; customer + restaurant; `malformed\|bad_signature\|expired`); **renew via OTP**; used by `/me`, `/api/wallet`, `/api/privacy/*` |
| `codes.ts` | **Code generation**: `CODE_ALPHABET` no `0 O 1 I`; `VOUCHER_PREFIX GIFT/BDAY/REF/BACK`; **voucher `PREFIX-XXXX-XXX`**; `generateVoucherCode` (**crypto `getRandomValues`; rejection sampling no modulo bias; `isTaken` retry ≤8**); `normalizeCodeInput`; `generateReferralCode` (**7-char**; retry); `_setRandomSourceForTests` |
| `money.ts` | **Integer minor units; no floats**; `roundMinor`; `percentOf`; `formatMoney` (**`Intl.NumberFormat`, `numberingSystem:latn` Western digits, ar-u-nu-latn**; currency; safe fallback); server-side only |
| `locale.ts` | **i18n**: `isLocale`, `pickLocale` (**no auto-switch; fallback**); `isRtl`/`dir` (**Arabic RTL**); `localize` (**requested→English→base; `approved`-only; hard rule 8**); `templateLanguageCode`; `Locale` |
| `time.ts` | **UTC storage; restaurant-tz display/scheduling; no deps**: `zonedParts`, `tzOffsetMs`, `zonedTimeToUtc` (**DST refine**), `addDays`, `addMinutes`, `localDate`, `nextLocalMidnight`, `localMidnightOffset`, `isWithinQuietHours` (**09–21 restaurant tz; start incl end excl; midnight-crossing**), `nextQuietHoursWindow`, `Birthday`, `nextBirthday` (**Feb-29 clamp; once-on/after**), `localDaysBetween`, `accountAgeDays`, `formatLocalDate`, `localMidnightOffset` |
| `ai.ts` | **AI assistant pure**: `AI_TOOLS` (**allowlist; read-only notes; no price/voucher tools**); `SearchMenuFilters`; `searchMenu` (diet/allergen-exclude/category/max_price/tags/query; **`vegetarian/vegan/halal/kosher/gluten_free/dairy_free`**); `offersView`; `benefitText`; `buildRuntimeSystemPrompt` (**menu JSON; boundaries; no invented dishes; untrusted input; no prompt reveal; allergen disclaimer**); `ALLERGEN_DISCLAIMER` en/ar/fr (**hard rule 7**); `checkSessionLimits`; **`AI_FORBIDDEN_CAPABILITIES`** + `isForbiddenTool` (**hard rules 3,6**); `SessionLimits` |
| `*.test.ts` | **Unit tests** for pure logic: `ai`, `codes`, `locale`, `messaging`, `orders`, `otp`, `pricing`, `retention`, `tableToken`, `time`, `voucher` (+ provider `whatsapp.test`, messaging `templates.test`) |

**`src/lib/db/` — Supabase:**

| File | What it does |
|---|---|
| `src/lib/db/supabase.ts` | **`adminClient()`** service-role (**server-only; bypasses RLS; explicit checks**; `persistSession:false`); **`readReplicaClient()`** (`SUPABASE_READ_REPLICA_URL`; **read-only; never write**); **`anonClient()`** (`SUPABASE_ANON_KEY`; **Supabase Auth staff login + Realtime; RLS applies**); throws if unconfigured |
| `src/lib/db/restaurant.ts` | **Single-restaurant loading**; `Restaurant` (`config` `resolveConfig`; `google_place_id`; `branding`; `currency`; `timezone`; `slug`); `getRestaurant(slug?)` (**cached 30 s**; per-process + shared); `mapRestaurant`; `googleReviewUrl` |

**`src/lib/providers/` — external integrations + mocks; factory switches on env** (`src/lib/providers/index.ts`):

| File | What it does |
|---|---|
| `index.ts` | **Provider factory**: `whatsappProvider()` (`WHATSAPP_PROVIDER=cloud`+creds→Cloud else **Mock**); `smsProvider()` (`http`→`HttpSms` else **Mock**); `emailProvider()` (`resend`→**Resend** else **Mock**); `aiProvider()` (`anthropic`+key→**Anthropic** else **Mock**); `rateLimiter()` (**Upstash** else **in-memory**); `analytics()` (**PostHog** else **noop**); shared `mockWhatsapp/mockSms/mockEmail`; lazy singletons |
| `whatsapp.ts` | `WhatsAppProvider`; `TemplateMessage`; `SendResult`; **`MockWhatsAppProvider`** (outbox; `failNext`; `notOnWhatsApp`; `inbound`; mock ids); **`CloudWhatsAppProvider`** (**Meta Graph `v21.0 /messages`**; `messaging_product`; template + body params; **auth copy-code button**; quick-reply `buttonPayloads`; `sanitizeParam` no line breaks/4-space; `not_on_whatsapp` err **131026/131047**; `wa_NNN`; `whatsappLangCode en/ar/fr`); **webhook `verifyWhatsAppSignature`** (`sha256=`; HMAC; `timingSafeEqual`); **`verifyWebhookChallenge`** (`hub.mode=subscribe`; verify token; challenge); `whatsapp.test.ts` |
| `sms.ts` | `SmsProvider`; **`MockSmsProvider`**; **`HttpSmsProvider`** (generic HTTP POST `{to,body}`; `Bearer`; `SMS_ENDPOINT`; `SMS_API_KEY`); **SMS fallback** |
| `email.ts` | `EmailProvider`; **`MockEmailProvider`**; **`ResendEmailProvider`** (**`https://api.resend.com/emails`**; `EMAIL_FROM`; `RESEND_API_KEY`); used for **gift code**, feedback inbox, background queue |
| `ai.ts` | `AiProvider`; `AiMessage`; `AiToolCall`; `AiTurnResult`; **`MockAiProvider`** (deterministic; never invents; `tokensUsed` est); **`AnthropicAiProvider`** (**`@anthropic-ai/sdk` lazy import**; `messages.create`; `max_tokens 1024`; **system cache_control ephemeral**; tool results trailing user; token usage); **classic menu works if AI down** |
| `ratelimit.ts` | `RateLimiter`; **`InMemoryRateLimiter`**; **`UpstashRateLimiter`** (fixed-window `INCR`+`PEXPIRE`; **fail-open**); `hashIp` (**SHA-256 salt; never raw IP**); `429`; `UPSTASH_REDIS_REST_*` |
| `analytics.ts` | `Analytics`; **`NoopAnalytics`**; **`PosthogAnalytics`** (`POST /capture/`; `POSTHOG_KEY/HOST`; never breaks app); **`EVENT_NAMES` whitelist** (scan, gift_yes/later, form_started/completed, otp_sent/verified, gift_issued, wallet_opened, chat_started/message, item_added, order_submitted/acknowledged, feedback_submitted, google_clicked, voucher_redeemed, referral_*, message_sent/delivered/read/failed, opt_out); **PII-key stripping**; **no PII; hard rule 4** |

**`src/lib/messaging/`:**

| File | What it does |
|---|---|
| `templates.ts` | **11 WhatsApp templates en/ar/fr** + `approval_status draft\|submitted\|approved`; `STOP_OFFERS_LABEL`; `getTemplate`; `renderTemplate` (positional `{{n}}`; strip line breaks); `templateLanguage`; mirrors `supabase/whatsapp-templates/templates.json` + `docs/WHATSAPP_TEMPLATES.md`; `templates.test.ts` |
| `dispatch.ts` | **Message dispatcher worker logic** (`dispatchDueMessages`; `dispatchOne`; `buildDispatchDeps`): due `scheduled_messages`; load restaurant/customer/consents; **`evaluateSendGuards`**; `marketingNoLongerApplicable` (cancel reminders if voucher redeemed/expired/void; skip if feedback already given); **`orderedParams`** + aliases; render; **`message_log`** attempts + provider ids + error; **WhatsApp + SMS fallback** (`hasSmsFallbackConsent`; `SMS_FALLBACK_ENABLED`); `message_sent` event; `monthly_budget_exceeded`; **reschedule/held/suppressed/failed/sent**; **idempotent; safe to retry**; `addMinutes` re-export |

**`src/lib/gift/`:**

| File | What it does |
|---|---|
| `claim.ts` | **`claimCustomer`**: `acceptTerms` required; **`verifiedPhoneToken`** proof (`SESSION_SECRET`; phone + restaurant match); **normalize phone + email**; **birthday day+month**; `defaultCountry`; **duplicate detection** by phone OR email; **create/update customer** (`phone_verified_at`; `referral_code`; `last_activity_at`; `locale`; **birthday locked**); **consents** service all channels + marketing `whatsapp+sms` if granted (`source`, `policy_version`, `ip_hash`); **session binding**; **registerReferral**; **welcome gift** (one-active checks; `scheduled\|active`; `GIFT-`; `rules`; `audit` `voucher.create`; `gift_issued`; **transactional WhatsApp + email** (`gift_code_delivery`; wallet URL; **background queue `enqueueEmail` + `drainLocal`**); **marketing reminders** D+5/D+12 if consent); `giftStatus issued\|existing\|already_consumed`; `existing`; `walletUrl` |
| `otp.ts` | **`startOtp`** (normalize; **rate limits phone 5/600 + IP 10/600 + session 5/600**; resend cooldown; **hash + salt + pepper**; 5-min; max attempts; insert `otp_requests`; **WhatsApp `otp_verify` + SMS fallback + explicit SMS**; `otp_sent`; **never logs code**); **`verifyOtpCode`** (latest unconsumed; verify; **increment attempts on invalid**; `consumed_at`; `otp_verified`; **`signVerifiedPhone`**; `OTP_PEPPER`) |

**`src/lib/orders/`:**

| File | What it does |
|---|---|
| `createOrder.ts` | **`createOrder`**: **duplicate guard** (`idempotency_key`; unique); **re-verify session + table match**; **load authoritative items + translations**; **recompute prices server-side**; `priceCart`; currency; **allergy detection** (`ALLERGY_HINT` + notes; or explicit); **`next_order_number()`** atomic (fallback count); insert `orders` + `order_items` snapshots; **staff notification `staff_new_order`** (utility; **no PII**; `order_delivery`; `staff_whatsapp_numbers` ≤3 or env; **SMS fallback**; `order_notifications`); `order_submitted` event; **feedback +45m** (`feedbackSchedule`; `feedbackUrl`; `marketing`; customer only); `last_seen_at`; `CreateOrderResult` |

**`src/lib/vouchers/`:**

| File | What it does |
|---|---|
| `redeem.ts` | **Staff-only redemption**: `redeemVoucher`; `normalizeVoucherCode`; **re-check server-side**; **one-voucher-per-bill** (`bill_ref` clash); `checkRedeemable`; **optimistic concurrency** `.eq(status, prev)`; update `redeemed_at/by`, `bill_total`, `bill_ref`; **audit `voucher.redeem`**; `voucher_redeemed`; **hard rule 9 trigger** (welcome-gift redeemed → `issueReferralReward` + **+2h `referral_invite`**); `ERROR_MESSAGE_KEYS`; `oneVoucherPerBill` |
| `referral.ts` | **`registerReferral`** (referrer lookup by code + restaurant; **self-referral block**; **new-customer only**; **anti-abuse**; `pending_admin_approval`; `referred_by`; `referral_friend_joined`); **`issueReferralReward`** (**hard rule 9**; `friendGiftRedeemed`; **cap 90-day**; `referral_enabled`; admin approval; `REF-` **10%**; `referral_reward_valid_days`; `source_ref referral:id`; `audit`; `referral_reward_issued`; **marketing `referral_reward`**; `referral.status rewarded`); **`adminApproveReferral`** (`admin_approved`; `pending_admin_approval:false`) |

**`src/lib/jobs/`:**

| File | What it does |
|---|---|
| `handlers.ts` | **Register queue handlers**: **`email`** (Resend; retry on failure; no PII); **`photo-resize`** (`sharp`; widths 400/800/1200; JPEG q80; `withoutEnlargement`; optional update table; **CDN/Storage note**); **`dispatch-message`** fast-track (scheduled_messages has own dispatcher); `registerAllJobHandlers` |
| `emailQueue.ts` | `enqueueEmail` (`job_queue type=email`; `idempotencyKey`); **`drainLocal`** (in-process `processJobQueue` `limit:5`; never blocks; safe alongside real worker **SKIP LOCKED + idempotency**); production separate worker `npm run jobs queue` |

**`src/lib/ai/`:**

| File | What it does |
|---|---|
| `chat.ts` | **AI runtime `runChat`**: restaurant config; **session limits**; **menu load** (approved translations; available; localized); **system prompt**; **cart** (`sessions.cart`); **agentic loop ≤4 rounds**; `isForbiddenTool`; **`executeTool`**: `search_menu`, `get_item`, `add_to_cart`, `remove_from_cart`, `view_cart`, `submit_order` (**explicit confirmation** `confirmed` flag **or `AFFIRMATIVE` in previous user turn** + non-empty cart; `createOrder`; **server re-price**; no PII), `get_my_offers` (**read-only; own active vouchers**); `mergeCartLines`; `priceCartSafe`; `saveCart`; **`events`/`chat_messages` logging no PII**; `ai_messages_used`/`ai_tokens_used`; **fallback** classic menu if AI down; `AFFIRMATIVE` multilingual; `ChatSession`; `ChatResult` |

### 5.13 `supabase/` — database (SQL; the only non-TypeScript app logic; RLS)

| File | What it does |
|---|---|
| `supabase/config.toml` | **Supabase CLI local config**: `project_id tablegift`; api `54321`; db `54322`/shadow `54320`; seed `./seed.sql`; auth; realtime; studio `54323` |
| `supabase/migrations/0001_init.sql` | **Schema** (see `docs/MIGRATION_PLAN.md` + `BACKEND_DESIGN.md` §ER): `pgcrypto`, `pg_cron`; `set_updated_at()`; **23 tables** + **`next_order_number()`** (+ `job_queue` in `0004` → 24 total); constraints; **indexes**; `restaurant_id` everywhere; **UTC**; birthday day+month; OTP hashed; `order_counters`; triggers. Exact table list: `restaurants`, `tables`, `menu_categories`, `menu_category_translations`, `menu_items`, `menu_item_translations`, `customers`, `consents`, `otp_requests`, `staff_users`, `vouchers`, `referrals`, `sessions`, `chat_messages`, `orders`, `order_items`, `order_notifications`, `feedback`, `scheduled_messages`, `message_log`, `events`, `audit_log`, `order_counters`, `job_queue` (added in 0004) |
| `supabase/migrations/0002_rls.sql` | **RLS on every table**; `staff_role()`, `is_staff()`, `is_admin()` (`security definer`); **public read**: menu (approved translations; active categories; restaurants; active tables); **no anon on PII**; **customers + vouchers no anon**; **staff** policies (`orders`, `order_items`, `order_notifications`, `vouchers`, `feedback`, `message_log`, `scheduled_messages`); **admin** policies (customers, consents, referrals, audit, staff, restaurants update, menu mgmt, tables); **`service_role` bypass**; least-privilege note; `deny all by default` |
| `supabase/migrations/0003_jobs.sql` | **pg_cron scheduling** (commented examples; `pg_net.http_post` + `JOB_SECRET`); **job list + schedules**; **SQL-only fallbacks** for voucher expire/activate; requires `pg_cron` + `pg_net`; external scheduler alternative; **idempotent + safe to retry** |
| `supabase/migrations/0004_job_queue.sql` | **`job_queue`** table (`status queued\|processing\|done\|failed\|dead`; `attempts`; `max_attempts 5`; `run_at`; `locked_at/by`; `last_error`; `idempotency_key` unique; `restaurant_id`); indexes; `set_updated_at`; **RLS service-role only**; **`claim_jobs(p_type,p_limit,p_worker)` `FOR UPDATE SKIP LOCKED`** atomic claim; `status→processing`; `attempts+1`; independent of `scheduled_messages`; scaling note |
| `supabase/seed.sql` | **Demo seed**: **`Casa Table` slug `casa`** (`America/New_York`, USD, `en`, config §2); **6 tables** `token_version 1`; `order_counters 0`; **staff `Staff`/`1234` + `Admin`/`admin1234`** (`pin_salt` + `sha256(salt:pin)`; **CHANGE IN PRODUCTION**); **menu categories + ~15 items en/ar/fr** (+ translations `approved`); `on conflict do nothing` |
| `supabase/whatsapp-templates/templates.json` | **WhatsApp template drafts** (mirror of `src/lib/messaging/templates.ts`; see `docs/WHATSAPP_TEMPLATES.md`); submit en/ar/fr to Meta; `approval_status`; native review |
| `supabase/.temp/cli-latest` | **[generated; gitignored]** Supabase CLI version cache (`v3.5.0`); **not** app data |

### 5.14 `tests/`

| File | What it does |
|---|---|
| `tests/e2e/full-journey.spec.ts` | **Playwright E2E scaffold** (mobile iPhone 13; **en/ar/fr** projects): `scan → claim → OTP → gift → chat → order → staff ack → redemption → feedback` (partly `test.skip`, needs seeded local Supabase + mock OTP capture; `TABLE_SCAN_URL`, staff `Staff`/`1234`); **Google review shown to ALL ratings; never rewarded**; `docs/PILOT_CHECKLIST.md`. Note: `tsconfig` excludes `tests`; `vitest` includes only `src/**` |

### 5.15 Unit tests inside `src` (`*.test.ts`, Vitest; `src/lib/domain/*.test.ts`, `src/lib/providers/whatsapp.test.ts`, `src/lib/messaging/templates.test.ts`)

Cover (spec §20 + README): **voucher rules + statuses + code gen + expiry + birthday eligibility + referral anti-abuse + reward timing**; **server price calc**; **OTP**; **signatures** (table token, wallet link, verified-phone, staff); **send guards** (consent/quiet-hours/freq-cap/budget); **STOP**; **order ack + escalation**; **locale fallback**; **retention schedules**; **AI tools + guardrails**; **templates**; **WhatsApp provider**; **time/DST**; **money**. (`npm test`; `vitest run`.)

### 5.16 `Prompt.md` / `README.md` (already listed) and generated artifacts

- **`[generated]` `node_modules/`, `.next/`, `dist/`, `tsconfig.tsbuildinfo`, `next-env.d.ts`, `.playwright`, `test-results/`, `playwright-report/`, `coverage/`, `supabase/.temp/`, `.git/`** — build output, caches, VCS. Not source.
- **Secrets** `.env`, `.env.local`, `.env.*.local` — gitignored; never committed; `.env.example` is the only env file in repo.

---

## 6. The important things

### 6.1 The TEN HARD RULES (spec §21 — never violate; enforced in code + tests)

1. **Never gate or filter who sees the Google review option; never reward reviews; never write review text for customers.** Every feedback screen shows **both** private-to-manager **and** a Google link **regardless of rating**; track `google_clicked` only; `private_to_manager=true`; Google Place ID configurable. (`src/app/feedback/[id]`, `src/app/api/feedback*`, `docs/COMPLIANCE_CHECKLIST.md`.)
2. **Never send a promotional message without active consent; never ignore quiet hours or the frequency cap.** (`evaluateSendGuards`.) Marketing needs **active per-channel marketing consent**; **09:00–21:00** restaurant-time quiet hours (reschedule); **≤4/30 days** (suppress); monthly budget; locale; suppression; idempotency. Transactional is separate and **free of promo content**; **STOP** opt-out honored immediately; marketing optional & unticked. **hard rule 2.**
3. **Never trust prices, totals, vouchers or user identity coming from the client or from the AI.** **Server-side recomputation** of every price/total from DB (`priceCart`); `subtotal` snapshots; **signed tokens** for identity; session + `token_version`; **staff-only redemption**; OTP-verified phone proof; zod; rate limits. **hard rule 3.**
4. **Never put customer personal data in staff WhatsApp messages, logs or analytics.** `staff_new_order`/`manager_low_rating` carry no PII; structured logs strip PII keys; analytics whitelist + strip; `events` no PII; `order_notifications.staff_number_ref` is the staff number; `message_log` no PII; `audit_log` no secrets. **hard rule 4.**
5. **Never block the menu behind the data form.** "Maybe later" → menu; classic menu always available; **AI down → classic menu**; invalid token message doesn't trap. **hard rule 5.**
6. **Never let the AI create or alter vouchers, prices or discounts.** AI tool **allowlist** only; **`AI_FORBIDDEN_CAPABILITIES`**; no price/voucher tool; **server re-pricing**; `get_my_offers` read-only; `submit_order` needs explicit confirmation; no prompt reveal; untrusted input. **hard rule 6.**
7. **Never state allergen safety as fact; always direct guests to confirm with staff.** Allergen disclaimer on every customer screen + menu + AI answers + QR PDF; `has_allergy` flagged to staff; `kind` + allergens are informational; no safety claims. **hard rule 7.**
8. **Never publish unapproved machine translations.** UI/message translations ship **human-reviewed**; DB translations `draft|approved`, **only `approved` served**; **fallback requested→English→base**; **AI drafts are `draft` until a human approves** (`/api/admin/translate`); never invent. **hard rule 8.**
9. **Never issue a referral reward before the friend's gift is redeemed by staff.** Reward checks `friendGiftRedeemed`; reward only triggered on staff redemption of welcome gift; not at signup; cap 5/90d; anti-abuse + admin approval. **hard rule 9.**
10. **Never store full birthdate; day and month only.** `birthday_day` + `birthday_month` only; no year; locked after signup; `Feb-29→Feb-28` clamp; no minors without guardian consent (ops). **hard rule 10.**

### 6.2 Core domain invariants & non-negotiables

- **Single restaurant** but **`restaurant_id` on every row**; never cross-restaurant reads; `wrong_restaurant` check; staff scoped to `staff.restaurant_id`.
- **Single source of truth = Postgres.** Cache/queue/rate-limit never source of truth; **idempotency** everywhere; **optimistic concurrency** for redemption; **atomic order numbers**; **RLS**.
- **Money = integer minor units.** No floats; `subtotal` + `unit_price_snapshot` + `price` ints; `benefit_value` percent or minor units; `bill_total` minor units; `formatMoney` only for display; **Western digits**.
- **All times UTC in DB**; display + scheduling in **restaurant timezone**; `RESTAURANT_TIMEZONE`/`restaurants.timezone`; DST-safe; quiet hours; birthday local; `next_order_number`; `valid_from` next local midnight; `expires_at` issue + N days; order `submitted_at`; `created_at/updated_at` `set_updated_at`.
- **No customer PII in logs, analytics, staff messages, audit diffs, cache keys.** PII keys stripped; IPs **hashed** (`IP_HASH_SALT`); OTP **hashed, never logged**; `phone_verified_at`; **birthday day+month only**; `email` lowercased; E.164.
- **Consent architecture.** **service** (required) vs **marketing** (optional, unticked) **separate**; per **channel** (`whatsapp|sms|email`); `granted_at/revoked_at` **revocation history kept**; `source` + `policy_version` + `ip_hash`; honor **opt-out immediately** (STOP + wallet toggle); marketing sends re-checked **at send time**.
- **No secrets in client.** `service_role` server-only; secrets env; `NEXT_PUBLIC_*` non-secret; secure headers; HTTPS in prod; no prompt/secret leakage; mocks never expose secrets; `.env*` gitignored.
- **Signed, revocable tokens.** Table token `token_version` revocation; wallet exp; verified-phone exp; staff exp; `JOB_SECRET`; webhook signature; **`timingSafeEqual`** everywhere.
- **Approved translations only**; English fallback; **`approved`**; no auto language switching; **RTL** Arabic; Western digits; LTR codes/numbers.
- **Order integrity.** Active session bound to valid table; `order_delivery`; `has_allergy`; `needs_attention`; `ORDER_DELIVERY`; `order_ack_timeout_seconds 90`; `kitchenView`; public-safe status.
- **Voucher integrity.** Terminal states; `void`; `one_voucher_per_bill`; `bill_ref` clash check; `min_spend/max_discount/requires_main_course/applies_to`; `source_ref`; `redeemed_by`; `redeemed_at`; **one active/scheduled welcome per phone+email**; birthday once/year; referral caps + anti-abuse.
- **Messaging integrity.** `scheduled_messages` unique `idempotency_key`; per-minute dispatcher; cancel-if-not-applicable; `message_log`; SMS fallback; `STOP`; `monthly_budget_exceeded`; `manager_low_rating`; `staff_new_order`.
- **Job/queue integrity.** Idempotent; `claim_jobs SKIP LOCKED`; retry + backoff; dead-letter; `unique idempotency_key`; `23505` treated as success; `JOB_SECRET`.
- **AI integrity.** Server-side; untrusted input; allowlist; no price/voucher mutation; no PII; session caps; rate limits; fallback; no system-prompt reveal; allergen disclaimer; `approval_status` for translations.

### 6.3 Money

- **Integer minor units** everywhere (`price`, `subtotal`, `unit_price_snapshot`, `benefit_value` for `fixed`, `min_spend`, `max_discount`, `bill_total`, `birthday_max_discount_amount`, `monthly_marketing_message_budget`, `monthly_marketing_budget_warning_threshold` fraction 0.8). `percent` benefit uses percent integer. `roundMinor`. `formatMoney` (`Intl`, `numberingSystem:latn`, `ar-u-nu-latn`, currency from `restaurants.currency`, default USD). Client display uses same; **authoritative values recomputed server-side**. `money.ts`.

### 6.4 i18n

- `Locale = en|ar|fr`, default `en`, `RTL_LOCALES=[ar]`, `LOCALES`. `next-intl`. `messages/{en,ar,fr}.json`. `dir`, `.ltr-num`, **Western digits**, `ar-u-nu-latn`, Noto Sans Arabic. `tg_locale` cookie + `POST /api/locale`; **no auto-switch**. `localize()` **approved-only + English fallback**. DB `*_translations(locale, status draft|approved, unique(entity,locale))`. `supported_locales`. `default_locale`. **Allergen disclaimer always.** Legal placeholders. `templateLanguageCode` en/ar/fr. Multilingual keywords (ack STOP).

### 6.5 Voucher engine (`src/lib/domain/voucher.ts`, `src/lib/vouchers/*`, `src/lib/gift/*`)

- **Types** `welcome_gift|birthday|referral_reward|winback`; **benefit** `free_item|percent|fixed`; **status** `scheduled|active|redeemed|expired|void`; **transitions**; `effectiveStatus`; **jobs** persist. **Codes** `GIFT/BDAY/REF/BACK-XXXX-XXX` (no `0O1I`, crypto, collision-retry, normalized). **Rules** JSON. **Timing** per type. **Redemption** staff-only, re-checked, `one_per_bill`, audit, optimistic concurrency, terminal `redeemed`. **One active welcome per phone+email**. **Birthday** once/year. **Referral** hard rule 9 + anti-abuse + cap + admin. **Winback** off default. **Admin void**. **Wallet** read + redemption info. **`/api/admin/vouchers`**.

### 6.6 Retention / messaging engine (`src/lib/domain/messaging.ts`, `retention.ts`, `src/lib/messaging/*`)

- **`scheduled_messages`** + per-minute `dispatch-messages`. **Templates** 11 en/ar/fr. **Categories** `authentication|utility|marketing`. **Send guards** (§6.2). **Idempotency.** **Cancellation.** **SMS fallback.** **STOP.** **`message_log`.** **Budget + alerts.** **Admin message center.** **`docs/WHATSAPP_TEMPLATES.md`.** Schedules listed in §9. **Winback optional.**

### 6.7 Orders (`src/lib/domain/orders.ts`, `src/lib/orders/createOrder.ts`, `src/app/api/orders*`, `src/app/api/staff/orders*`)

- **Active session + valid table**; **server re-price**; **duplicate guard**; **atomic number**; **snapshots**; **`order_delivery`**; **staff no-PII**; **SMS fallback**; **90 s escalation**; **multilingual ack**; **status flow**; **guest view**; **feedback scheduling**; **`ORDER_DELIVERY`**; `has_allergy`; `needs_attention`; `audit`.

### 6.8 AI (`src/lib/domain/ai.ts`, `src/lib/ai/chat.ts`, `src/lib/providers/ai.ts`, `src/app/api/chat`)

- **Claude server-side**; **SSE**; **tool use allowlist**; **no price/voucher powers**; **read-only offers**; **explicit confirmation**; **server re-price**; **prompt caching**; **session caps**; **rate limits**; **untrusted input**; **no PII**; **no prompt reveal**; **allergen disclaimer**; **classic menu fallback**; **mock**; `/api/admin/translate` draft-only (hard rule 8). Model `claude-haiku-4-5-20251001`, `ai_model`, `ai_max_messages_per_session 40`, `ai_max_tokens_per_session 50000`. `docs/COMPLIANCE_CHECKLIST.md` (Anthropic DPA + retention).

### 6.9 Security & privacy (`src/lib/*`, `next.config.mjs`, `supabase/migrations/0002_rls.sql`, `docs/SECURITY_REVIEW.md`, `docs/COMPLIANCE_CHECKLIST.md`)

- **AuthN/Z**: signed HMAC tokens; **PIN sha256** + `timingSafeEqual`; **Supabase Auth** staff; `staff|admin`; `service_role` server-only; `requireStaff`; `JOB_SECRET`; webhook `X-Hub-Signature-256` + verify-token; restaurant-scoping; **no anon on PII**.
- **Input**: zod everywhere; rate limits; `429`; `422`; safe errors; no raw IP; CSV-safe; `sanitizeParam`; no line-break injection in templates.
- **Platform**: secure headers (CSP/`X-Frame-Options`/`nosniff`/`Referrer-Policy`/`Permissions-Policy`); `poweredByHeader:false`; HTTPS; no secrets in client; `X-Forwarded-For`; hashed IP; `.env*` ignored.
- **Privacy**: **export + delete (anonymize)**; **retention job** 24 mo; **consent + revocation**; **opt-out**; no PII in logs/analytics/staff; **Google hard rule 1**; **legal pages placeholder for legal review**; **no child data without guardian**; `docs/COMPLIANCE_CHECKLIST.md`; DPAs (Supabase/Resend/WhatsApp/Anthropic) + transfers noted.
- **Audit**: `audit_log` (actor, action, entity, `entity_id`, `diff`, no secrets; system); `message_log`; `order_notifications`; `events`; `scheduled_messages`; `job_queue.last_error`; correlation ids.

### 6.10 Background jobs (`src/jobs/*`, `src/app/api/jobs/[name]`, `src/lib/queue.ts`, `supabase/migrations/0003_jobs.sql`, `0004_job_queue.sql`, `docker/jobs-loop.sh`)

- **Cron jobs** (idempotent; `JOB_SECRET`; `now` injectable; `docs/DEPLOYMENT.md`): **`dispatch-messages` 1m; `order-escalation` 1m; `expire-vouchers` hourly; `activate-scheduled` daily; `daily-birthday` 09:00 local; `data-retention-cleanup` daily.** Also **`queue`** worker (generic `job_queue`). Run via `npm run jobs <name>` **or** `POST /api/jobs/<name>` **or** pg_cron **or** docker jobs-loop. **SQL fallbacks** for voucher lifecycle. See **`BACKEND_DESIGN.md`** §jobs. §9.

### 6.11 Providers & mocks (`src/lib/providers/*`, env)

- **Mock→real by env.** Nothing real needed locally. **WhatsApp** `mock|cloud`; **SMS** `mock|http`; **email** `mock|resend`; **AI** `mock|anthropic`; **rate-limit** in-memory vs Upstash; **analytics** noop vs PostHog; **cache** memory vs Upstash. **No secrets in client.** `docs/DEPLOYMENT.md`. Shared mock outboxes. **Real provider caveats:** verify current official docs; template approval; webhook security; `not_on_whatsapp` codes; Anthropic model names/field names; Supabase RLS/Realtime/pg_cron; `README` "Known scope notes".

### 6.12 Database (`supabase/*`, `src/lib/db/*`)

- **Postgres 15**; **UTC**; **`restaurant_id` everywhere**; **RLS everywhere**; **least privilege**; **approved translations**; **hashed OTP**; **unique constraints + partial uniques**; **indexes**; **triggers `set_updated_at`**; **`next_order_number()`**; **`claim_jobs()`**; `pgcrypto`; `pg_cron`. **Migrations ordered `0001→0004` + seed**; **`service_role` bypass**; `anonClient`/`adminClient`/`readReplicaClient`. **Backups/PITR** (`docs/DEPLOYMENT.md`). **No full birthdate.** **RLS staff/admin helpers.** `docs/MIGRATION_PLAN.md`.

### 6.13 Configuration

- **Restaurant `config` JSONB** merged over **`DEFAULT_CONFIG`** + **zod `ConfigSchema`** (`resolveConfig`; admin `PUT /api/admin/settings`; safe fallback). §7. Plus `name`, `slug`, `timezone`, `currency`, `default_locale`, `google_place_id`, `branding`, `privacy_policy`, `terms`. **Everything section-2 editable in admin.**
- **Env** (`src/lib/env.ts`, `.env.example`, `docs/DEPLOYMENT.md`): §8. **zod at boot**; production fail-loud; dev lenient; **dev `*-change-me` secrets must be replaced**; `JOB_SECRET`; `ORDER_DELIVERY`; `STAFF_WHATSAPP_NUMBERS`; `RESTAURANT_TIMEZONE`; `SUPABASE_READ_REPLICA_URL`; `ENABLE_JOBS_SCHEDULER`; `JOBS_TARGET_URL`; Docker `PORT/HOSTNAME`; `JWT_SECRET`; `POSTGRES_*`.
- **Feature flags in config**: `order_delivery`, `winback_enabled`, `birthday_enabled`, `referral_enabled`, `marketing_*`, `one_voucher_per_bill`, `winback_*`, `ai_*`, `data_retention_*`, etc.

### 6.14 Testing & CI

- **Vitest** unit (156+; pure domain; providers; templates); `happy-dom`; alias `@`. `npm test`. `test:watch`.
- **Playwright** E2E scaffold; `tests/e2e`; mobile iPhone 13; **en/ar/fr**; seeded local Supabase; mocks; `test:e2e`; `test:all`. CI `e2e` scaffolded.
- **CI** `.github/workflows/ci.yml`: `lint`, `typecheck`, `test`, `build`; mock providers; Node 22; E2E scaffold; `npm run test:all`.
- **Type checking** strict; **lint**. **No tests hit real providers.** **`_setRandomSourceForTests`.** `docs/PILOT_CHECKLIST.md` for pilot verification. `docs/SECURITY_REVIEW.md`.

### 6.15 Conventions & "how it's written"

- **TypeScript only** app code; **server routes** `route.ts`; **client components** `"use client"`; `AppShell`; `@/` alias; **zod**; **`json()`/errors**; **no `console.*` in app/job code — `logger`**; **PII-free**; `readonly`; `noUncheckedIndexedAccess` safe `!`/`??`; injectable `now`; **idempotent**; **single-purpose modules**; **mocks + factory**; **no extra dependencies**; **comments reference spec section** ("spec section X", hard rule N); **simple, boring, well-tested** (`Prompt.md` §0).
- **`service_role` never in client**; **never trust client/AI**; **always server re-price**; **never store secrets/OTP/full birthdate/raw IP**; **never send PII to staff/logs/analytics**; **never publish unapproved translations**; **never gate/reward Google reviews**; **never let AI alter money/vouchers**; **menu never blocked**; **allergen disclaimer always**; **staff-only redemption**; **referral hard rule**; **idempotency + retry + dead-letter**; **HTTPS + secure headers + RLS**.

### 6.16 Known scope notes (from `README.md`)

- **Single restaurant.** Some **admin pages render JSON over fully-built admin APIs** (not bespoke forms). A **QR-scanning component** for redemption is provided at API level + manual code entry on staff screen. **Supabase Realtime is wired for the board with a reliable polling backup.** **Playwright E2E is scaffolded** against seeded local Supabase. **WhatsApp template rules / Supabase RLS/Realtime/pg_cron / Anthropic tool-use + prompt-caching field names / next-intl v3 API** should be **verified against current official docs before production** (`README` "Notes / conflicts with current docs"). **"Sent to kitchen" only after delivery webhook or board ack.** Legal texts are **placeholders for legal review**. Demo PINs **change**. `winback` off by default. **Winback + some admin views minimal.** `scripts/` empty. `supabase/.temp` generated. `GET /api/wallet` returns `renewPath: /api/wallet/renew?...`, but **no `/api/wallet/renew` route exists**; actual renewal is `POST /api/wallet` (re-signs fresh token) or OTP. (Documented as-is.)

---

## 7. Default configuration values

`DEFAULT_CONFIG` (`src/lib/domain/config.ts`, spec §2, editable in admin `config` JSONB; `ConfigSchema` zod; `resolveConfig` deep-merge + validate + fallback; `restaurants.timezone/currency/default_locale` separate; seeded values in `supabase/seed.sql`):

| Key | Default | Notes |
|---|---|---|
| `default_locale` | `en` | `en/ar/fr` |
| `supported_locales` | `["en","ar","fr"]` | ≥1 |
| `timezone` | `UTC` | restaurant tz (seed uses `America/New_York`); scheduling/display; `RESTAURANT_TIMEZONE` env fallback |
| `currency` | `USD` | `restaurants.currency`; minor units; `formatMoney` |
| `gift_offer_name` | `Free appetizer` | |
| `gift_validity_days` | `15` | expires = issue + N |
| `gift_redeemable_from_delay_days` | `1` | valid from next local midnight + N |
| `gift_requires_main_course` | `false` | rule |
| `gift_reminder_days_after_issue` | `[5,12]` | marketing if consent |
| `birthday_enabled` | `true` | |
| `birthday_benefit_percent` | `20` | % off **food** |
| `birthday_max_discount_amount` | `0` | `0`=no cap; minor units |
| `birthday_lead_days` | `7` | issuance before birthday |
| `birthday_valid_days` | `7` | from birthday |
| `birthday_min_account_age_days` | `14` | |
| `referral_enabled` | `true` | |
| `referral_friend_gets` | `welcome_gift` | |
| `referral_reward_percent` | `10` | |
| `referral_reward_valid_days` | `30` | |
| `referral_reward_cap` | `5` | per referrer per **90 days** |
| `one_voucher_per_bill` | `true` | no stacking |
| `marketing_quiet_hours` | `{start:"09:00",end:"21:00"}` | restaurant tz; marketing only; start incl end excl |
| `max_marketing_messages_per_customer_per_30_days` | `4` | frequency cap |
| `monthly_marketing_message_budget` | `0` | `0`=unset |
| `monthly_marketing_budget_warning_threshold` | `0.8` | fraction; `monthly_budget_exceeded` alert |
| `feedback_message_delay_minutes` | `45` | `feedback_request`; marketing |
| `winback_enabled` | `false` | optional |
| `winback_after_days` | `{min:30,max:45}` | |
| `otp_length` | `6` | 4–10 |
| `otp_expiry_minutes` | `5` | |
| `otp_max_attempts` | `3` | |
| `otp_resend_cooldown_seconds` | `30` | |
| `order_delivery` | `both` | `whatsapp\|board\|both`; `ORDER_DELIVERY` env |
| `order_ack_timeout_seconds` | `90` | escalation |
| `staff_whatsapp_numbers` | `[]` | 1–3; `STAFF_WHATSAPP_NUMBERS` env comma-separated |
| `ai_model` | `claude-haiku-4-5-20251001` | `AI_MODEL` env; fast low-cost; configurable |
| `ai_max_messages_per_session` | `40` | |
| `ai_max_tokens_per_session` | `50000` | |
| `data_retention_months_after_last_activity` | `24` | anonymize + purge |

**Rate-limit defaults (code):** OTP `5/600 phone`, `10/600 IP`, `5/600 session`; claim `5/600`; orders `10/300 session`; chat `30/60 session` + `60/60 IP`; staff-login `5/300`; `otp` cooldown `30`; wallet TTL `30d`; verified-phone TTL `600`; staff token `12h`; restaurant cache `30s`; voucher-code retries `8`; job `max_attempts 5`; backoff `≤300s`; `FOR UPDATE SKIP LOCKED` `limit` `10/25/5`; `message` `scheduled→…`; `order_ack 90s`; `kitchen` `3s`/`2.5s` polling; **`hard rule` non-configurable** list §6.1.

---

## 8. Environment variables

**Server-only, zod-validated (`src/lib/env.ts`); never in client; `.env.example`; `docs/DEPLOYMENT.md`; `docs/SECURITY_REVIEW.md`.** `NEXT_PUBLIC_*` are **non-secret**. Production **fail-loud**; dev lenient. Dev defaults `*-change-me` **must be replaced in production**. Full table in `.env.example`; key groups:

- **App:** `NODE_ENV`, `NEXT_PUBLIC_APP_URL`, `PORT`, `HOSTNAME`.
- **Supabase:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (**service role server-only**), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_READ_REPLICA_URL`, `SUPABASE_JWT_SECRET`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_USER`, `SUPABASE_EXTERNAL_URL`.
- **AI:** `AI_PROVIDER mock|anthropic`, `ANTHROPIC_API_KEY`, `AI_MODEL`.
- **WhatsApp:** `WHATSAPP_PROVIDER mock|cloud`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`.
- **SMS:** `SMS_PROVIDER mock|http`, `SMS_API_KEY`, `SMS_ENDPOINT`, `SMS_FALLBACK_ENABLED`.
- **Email:** `EMAIL_PROVIDER mock|resend`, `RESEND_API_KEY`, `EMAIL_FROM`.
- **Rate limit / cache:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
- **Analytics:** `POSTHOG_KEY`, `POSTHOG_HOST`.
- **Secrets:** `TABLE_TOKEN_SECRET`, `WALLET_LINK_SECRET`, `OTP_PEPPER`, `IP_HASH_SALT`, `SESSION_SECRET`, `JOB_SECRET`.
- **Orders / staff:** `ORDER_DELIVERY`, `STAFF_WHATSAPP_NUMBERS`.
- **Locale / time:** `RESTAURANT_TIMEZONE`.
- **Jobs / Docker:** `JOB_SECRET`, `JOBS_TARGET_URL`, `ENABLE_JOBS_SCHEDULER`, `JOBS_*`, `RESTAURANT_TIMEZONE`.
- **Spec §22 core list:** `NEXT_PUBLIC_APP_URL, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, AI_MODEL, WHATSAPP_PROVIDER, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_BUSINESS_ACCOUNT_ID, WHATSAPP_ACCESS_TOKEN, WHATSAPP_WEBHOOK_VERIFY_TOKEN, WHATSAPP_APP_SECRET, SMS_PROVIDER, SMS_API_KEY, RESEND_API_KEY, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, POSTHOG_KEY, TABLE_TOKEN_SECRET, WALLET_LINK_SECRET, ORDER_DELIVERY, STAFF_WHATSAPP_NUMBERS, RESTAURANT_TIMEZONE`.

---

## 9. Background jobs

Two **separate** mechanisms (see `BACKEND_DESIGN.md` §jobs):

**(A) Cron jobs** — idempotent domain jobs; run `npm run jobs <name>` **or** `POST /api/jobs/<name>` (`Authorization: Bearer JOB_SECRET`) **or** pg_cron (`0003_jobs.sql`) **or** docker `jobs-loop.sh`:

| Job name | Schedule | What it does | Source |
|---|---|---|---|
| `dispatch-messages` | **every 1 min** | due `scheduled_messages` + send guards + `message_log` + SMS fallback; reschedule/hold/suppress | `src/jobs/dispatchMessages.ts` → `src/lib/messaging/dispatch.ts` |
| `order-escalation` | **every 1 min** | unacknowledged `new` orders > `order_ack_timeout_seconds` (90 s) → resend + alert 2nd number + `needs_attention` + `order_escalated` | `src/jobs/orderEscalation.ts` |
| `expire-vouchers` | **hourly** | `scheduled\|active` → `expired` when past `expires_at`; audit `voucher.expire` | `src/jobs/expireVouchers.ts` |
| `activate-scheduled` | **daily** | `scheduled` → `active` when `valid_from ≤ now < expires_at` | `src/jobs/expireVouchers.ts` |
| `daily-birthday` | **daily 09:00 restaurant time** | birthday eligibility → `birthday` voucher + optional `birthday_offer`; once/year | `src/jobs/dailyBirthday.ts` |
| `data-retention-cleanup` | **daily** | anonymize inactive customers (24 mo) + purge events + revoke + cancel scheduled | `src/jobs/dataRetentionCleanup.ts` |

CLI adds **`queue`** (`npm run jobs queue`): process `job_queue` `limit:25`. `docker/jobs-loop.sh` maps the above to a **60 s loop** (hourly/daily/09:00-local tracking). `src/jobs/genQr.ts` (`npm run qr`) is a **manual utility**, not a cron job.

**(B) Generic job queue** — `job_queue` (`0004_job_queue.sql`); `src/lib/queue.ts` + `src/lib/jobs/handlers.ts`; `claim_jobs()` `FOR UPDATE SKIP LOCKED`; idempotency key; retry + exponential backoff; **dead-letter `dead`**; handlers `email`, `photo-resize`, `dispatch-message`; `enqueueEmail`; `drainLocal`; `processJobQueue`. Email (e.g. **gift code**) uses it. `docs/SCALING.md`.

---

## 10. Glossary

- **TableGift** — product name. **Single restaurant.** `restaurant_id`. Slug `casa` (seed). App name `TableGift`; header `TG`.
- **QR scan** — `/r/[slug]/t/[token]`. **Signed table token** — HMAC. `token_version` revocation. **`scan`** event. **`tg_session`**.
- **Session** — `sessions` row bound to table; active; `cart`; `ai_*_used`; `customer_id`. `ValidatedSession`.
- **Gift / welcome gift** — free appetizer `welcome_gift`. `GIFT-XXXX-XXX`. `gift_issued`. one active per phone+email. `giftStatus`.
- **OTP** — 6-digit hashed 5-min 3-attempt. `otp_requests`. `otp_verify`. `verifiedToken`. `OTP_PEPPER`. SMS fallback.
- **Voucher** — `welcome_gift|birthday|referral_reward|winback`. `free_item|percent|fixed`. `scheduled|active|redeemed|expired|void`. `rules`. staff redemption. `one_voucher_per_bill`. `bill_ref`/`bill_total`. `source_ref`.
- **Consent** — `service|marketing`. `whatsapp|sms|email`. `granted_at/revoked_at`. `source`. `policy_version`. hard rule 2 + 10. `STOP`. `opt_out`. `suppressed`. `number_on_whatsapp`.
- **Order** — `new|acknowledged|preparing|served|cancelled`. `number`. `order_items` snapshots. `subtotal`. `has_allergy`. `needs_attention`. `order_notifications`. `ORDER_DELIVERY`. `kitchenView`. **`ORDER n` ack `OK/تم/REÇU`.** 90 s escalation. `ORDER_DELIVERY`. `feedback`.
- **Referral** — `referral_code`. `/join/[code]`. `referrals joined|redeemed|rewarded|rejected`. `REF-`. hard rule 9. `referral_cap`. `adminApproveReferral`. `referred_by`.
- **Retention** — `scheduled_messages`. `message_log`. templates. guards. D+5/D+12. +2h. +45m. 09:00 birthday. `winback`. `message_center`. `STOP`.
- **Message** — `MessageCategory`. `MessageStatus`. `STOP_OFFERS_LABEL`. `manager_low_rating`. `staff_new_order`. `gift_code_delivery`. `otp_verify`. `feedback_request`. `birthday_offer`. `referral_invite`. `referral_reward`. `winback`. `gift_reminder_1/2`.
- **Staff** — `staff_users`. `staff|admin`. PIN. `tg_staff`. `requireStaff`. `redeemed_by`. `manager`. `STAFF_WHATSAPP_NUMBERS`. Supabase Auth `auth_user_id`.
- **Admin** — role `admin`. `/admin`. `audit_log`. `GET/PUT /api/admin/settings`. etc.
- **Wallet** — `/me`. signed magic link. `WALLET_LINK_SECRET`. export/delete. opt-out. `/api/wallet`. `renew`. `walletUrl`.
- **Privacy** — `/privacy`. `/terms`. `/api/privacy/export`. `/api/privacy/delete`. `anonymizeCustomer`. retention. `docs/COMPLIANCE_CHECKLIST.md`. no PII. `data-retention-cleanup`.
- **AI** — `POST /api/chat`. `runChat`. Claude. SSE. `AI_TOOLS`. hard rules 3/6/7. `AiChat`. `/api/admin/translate`. `ai_model`. `MockAiProvider`. classic-menu fallback. `ai_messages_used`.
- **i18n** — `en/ar/fr`. RTL. `tg_locale`. `messages/`. `localize`. `approved`. `draft`. `LanguageSwitcher`. `dir`. Western digits.
- **Job / queue** — `scheduled_messages`. `job_queue`. `claim_jobs`. `JOB_SECRET`. `POST /api/jobs/[name]`. `npm run jobs`. `jobs-loop`. `pg_cron`. `JOB_SECRET`. idempotent.
- **Provider** — `WhatsAppProvider`, `SmsProvider`, `EmailProvider`, `AiProvider`, `RateLimiter`, `Analytics`, `Cache`. mock→real. `src/lib/providers`.
- **`service_role`** — Supabase server key; **bypasses RLS**; **never in client**. `adminClient`. `anonClient`. `readReplicaClient`. RLS.
- **Minor units** — integer money. `formatMoney`. **UTC + restaurant tz**. `set_updated_at`.
- **`AppConfig`** — `restaurants.config` + `DEFAULT_CONFIG`. `ConfigSchema`. `resolveConfig`.
- **`ORDER_DELIVERY`** — `whatsapp|board|both`.
- **Spec references** — `Prompt.md` sections 0–22; code comments `spec section N`; hard rule N; `docs/*`.

---

*End of `PROJECT_OVERVIEW.md`. Companion graphical design + runtime: **`BACKEND_DESIGN.md`**. No code was modified.*
