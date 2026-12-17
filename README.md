# TableGift

**Status:** Pilot-ready after checklist — QR gift + AI menu + pay-at-table ordering + retention engine for **one restaurant**.  
Built with TypeScript (Next.js App Router), Supabase Postgres + RLS, Tailwind CSS (with Arabic RTL), Vitest, Playwright, and Docker.

> Full product specification: [Prompt.md](Prompt.md) · Runtime & troubleshooting guide: [RUN_AND_STATUS.md](RUN_AND_STATUS.md) · Backend architecture: [BACKEND_DESIGN.md](BACKEND_DESIGN.md)

---

## 1. What It Does (Three Surfaces)

### A. Customer App (Mobile-First Funnel)
- **QR Landing (`/r/[slug]/t/[token]`):** Signed HMAC table tokens (`TABLE_TOKEN_SECRET`), revocable/rotatable per table (`token_version`). Shows restaurant & table context, gift value, trust line, returning-guest wallet shortcut, and graceful invalid-token fallback.
- **Low-Friction Gift Claim (`/gift`):**
  - Requires **first name + phone** only (email is **optional** and can be added later in `/me`; birthday day+month is **optional** via a separate opt-in checkbox).
  - Country-code selector defaulting to `+212`, `localStorage` draft persistence, honeypot anti-bot field, and rate limiting.
  - **6-digit OTP** (`5 min` expiry, `3` attempts, atomic DB attempt counter, WebOTP auto-read on Android, WhatsApp + SMS fallback).
  - Welcome gift (`GIFT-XXXX-XXX`) is **usable starting tomorrow** and valid for 15 days; **one active/scheduled welcome gift per customer** enforced by DB unique partial index + conflict handling.
- **Menu & AI Waiter (`/menu`):**
  - Classic menu works even if AI is down. Approved-only `en`/`ar`/`fr` translations with English fallback.
  - Sticky categories, search, dietary filters (`vegetarian`, `vegan`, `halal`), **86 / "Sold out"** badges (`is_available`), per-item notes, quantity steppers, **pay-at-table** checkout with `Idempotency-Key` protection, and **server-side pricing** (client prices are ignored).
  - Floating **AI Waiter** bubble (`POST /api/chat`, Claude with tool use, strict guardrails, silent fallback to classic menu).
  - **Ask waiter** (`POST /api/waiters/call`) and **Request bill** (`POST /api/bill/request`).
- **Live Order Status (`/order/[id]`):**
  - 5-step timeline (`Received → Acknowledged → Preparing → Served → Delivered`), 90s escalation reassurance banner, offline reconnecting banner, Call waiter / Request bill buttons.
- **Feedback & Google Review (`/feedback/[id]`):**
  - Once-per-visit 1–5 emoji rating + tags + optional comment. Low ratings (`≤ 2`) show private manager message first; **Google review link is shown to EVERYONE**, never gated, never prewritten, never rewarded (`google_clicked` tracked).
- **Referral (`/r/[slug]/join/[code]`) & My Wallet (`/me`):**
  - Referral rewards unlock only after the friend's welcome gift is redeemed by staff, with anti-abuse flags + admin review queue.
  - `/me` uses signed, expiring, revocable magic links (`wallet_token_version`) showing scannable voucher QRs, referral share, optional email/channel preferences, 30-day snooze, opt-out, and GDPR data export/delete.
- **i18n, RTL & PWA:** `en`/`ar`/`fr` switcher on every page, Arabic RTL with Western digits for codes/prices/phones, service worker (`public/sw.js`) + manifest (`public/manifest.webmanifest`).

### B. Employee App (`/staff`) — Mobile-First, One-Handed
- **PIN Login & Shared-Device Lock (`/staff/login`):** Numeric keypad, "Remember my name on this device", `httpOnly` cookie session, **2.5-minute inactivity auto-lock**, and always-visible **Switch user** button.
- **Order Board (`/staff/board`) & Detail (`/staff/orders/[id]`):**
  - Live cards with elapsed timer, allergy badge, sticky red **90s escalation banner**, sound + vibration alerts (with mute toggle), Open/Mine/Escalated/All filters, and offline ack queue.
  - Role-checked pipeline transitions (`received → acknowledged → preparing → served → delivered | cancelled`), **Flag issue**, and audit logging.
- **Voucher Redemption (`/staff/redeem`):** Camera QR scanner (`BarcodeDetector`) + fast autofocus manual entry, guest first name preview, explicit **one-voucher-per-bill** confirmation, DB-enforced single redemption per `table_session`, and 3s auto-return to board.
- **Tables (`/staff/tables`), 86 Board (`/staff/86`), My Shift (`/staff/shift`), Help (`/staff/help`):**
  - Table states (`free | seated | order_open | bill_pending`), open/close table sessions, full-screen guest QR modal, instant item 86 toggle, shift metrics + handover notes, and **Call Manager**.

### C. Manager App (`/admin`) — Desktop-First, Responsive
- **Overview (`/admin`):** Live today KPIs (orders, new guests, vouchers redeemed, avg ack time, open escalations, feedback avg, Google clicks, redeemed bill value), 7-day order trend chart, open alerts strip, and header alert bell.
- **Full Management Screens:**
  - **Orders (`/admin/orders`):** Filter by status, override status / void with reason + audit.
  - **Alerts (`/admin/alerts`):** Alert rules (`escalation`, `low_feedback`, `budget_80`, `template_rejected`, `referral_pending`, `redemption_failure_spike`) + acknowledge events.
  - **Tables (`/admin/tables`):** Live QR cards, add table, rotate QR token (invalidates old QRs), download printable PDF (`1/page` or `2×2` sheet with Arabic `NotoSansArabic` font support in Docker).
  - **Menu (`/admin/menu`):** Item CRUD, availability toggles, and AI draft translation tool (`POST /api/admin/translate`).
  - **Vouchers (`/admin/vouchers`):** Status filters, search by code, extend expiry, void with reason, bulk expire.
  - **Customers & GDPR (`/admin/customers`):** Search, marketing-consent filter, CSV export, anonymize on request, and pending `data_requests` export/delete queue.
  - **Referrals (`/admin/referrals`):** Review flagged referrals, approve or reject with reason.
  - **Feedback (`/admin/feedback`):** Unhandled low ratings pinned top, mark handled with manager note.
  - **Message Center (`/admin/messages`):** **PAUSE ALL SENDS** kill switch, monthly marketing budget meter, template list, message log, and test send.
  - **Staff (`/admin/staff`):** Create staff, assign granular roles, reset PIN, activate/deactivate.
  - **Analytics (`/admin/analytics`), Settings (`/admin/settings`), Audit Log (`/admin/audit`).**

---

## 2. Roles & Permissions Matrix

Defined in `src/lib/staff/permissions.ts` and enforced at every `/api/admin/*` and `/api/staff/*` route via `requirePermission(...)`:

| Role | Scope |
|---|---|
| `owner` | Full access including settings, marketing budget, staff management (including owners), and secrets rotation |
| `manager` | Orders override, vouchers, customers, feedback, messages, menu, tables, analytics, staff (except owner), GDPR data-requests, audit, alerts |
| `waiter` | Order board, ack/status transitions, early cancel (before preparing), voucher redeem, tables & sessions, 86 toggle, shift notes, call manager |
| `host` | Tables, open/close sessions, show table QR, voucher redeem, call manager |
| `kitchen` | Order board, move orders to `preparing` / `served`, 86 toggle |
| `runner` | Order board, move orders to `served` / `delivered` |

---

## 3. Quick Start with Docker (Recommended)

Runs Postgres (`supabase/postgres:15.1.0.117`), PostgREST, GoTrue Auth, Nginx API gateway, the Next.js app, and the background jobs worker in one stack:

```powershell
docker desktop start
docker compose up -d --build
```

- **App:** `http://localhost:3000` (healthcheck: `GET /api/health`)
- **Dev Mock Outbox (inspect OTPs & mock messages):** `http://localhost:3000/dev/outbox`
- **Staff / Manager Login:** `http://localhost:3000/staff/login`
  - Demo Waiter: `Staff` / `1234`
  - Demo Owner: `Admin` / `admin1234`
- **Supabase API Gateway:** `http://localhost:54321` (`/rest/v1/*`, `/auth/v1/*`)
- **Postgres:** `localhost:54322` (`postgres` / `postgres`)

Migrations (`0001_init.sql` through `0006_phase0_foundation.sql`) and `supabase/seed.sql` (restaurant `casa`, 6 tables, 16 items in `en`/`ar`/`fr`, demo staff) are applied automatically on first boot via `docker/db/zz-init-tablegift.sh`.

To reset the database and re-apply all migrations + seed:
```powershell
docker compose down -v
docker compose up -d --build
```

---

## 4. Local Node Development (Without Docker for the App)

```bash
cp .env.example .env.local
npm install
# Point SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY to local Docker or cloud Supabase
npm run dev    # http://localhost:3000
```

Mock providers are enabled by default (`WHATSAPP_PROVIDER=mock`, `SMS_PROVIDER=mock`, `EMAIL_PROVIDER=mock`, `AI_PROVIDER=mock`). Inspect mock OTPs, WhatsApp templates, SMS, and emails at `/dev/outbox` (when `ENABLE_DEV_OUTBOX=true` or `NODE_ENV !== "production"`).

---

## 5. Environment & Mock vs Real Providers

See [.env.example](.env.example). In `NODE_ENV=production`, `src/lib/env.ts` rejects missing or placeholder (`dev-*`, `change-me`, `< 32` chars) secrets, and `src/lib/staff/auth.ts` refuses to boot/login with demo `1234` / `admin1234` PIN hashes unless `ALLOW_DEMO_CREDENTIALS=true`.

| Concern | Mock (Local Default) | Production |
|---|---|---|
| WhatsApp | `WHATSAPP_PROVIDER=mock` | `=cloud` + `WHATSAPP_*` |
| SMS | `SMS_PROVIDER=mock` | `=http` + `SMS_API_KEY`, `SMS_ENDPOINT` |
| AI Waiter | `AI_PROVIDER=mock` | `=anthropic` + `ANTHROPIC_API_KEY`, `AI_MODEL` |
| Email | `EMAIL_PROVIDER=mock` | `=resend` + `RESEND_API_KEY`, `EMAIL_FROM` |
| Rate Limiting | In-memory | Upstash `UPSTASH_REDIS_REST_*` (required when `MULTI_INSTANCE=true`) |
| Analytics | No-op | `POSTHOG_KEY`, `POSTHOG_HOST` (no PII) |
| Dev/Demo Flags | `ENABLE_DEV_OUTBOX=true`, `SHOW_DEMO_QR=true` | Set both to `false` in production |

---

## 6. Background Jobs & Cron

Run via `POST /api/jobs/<name>` (`Authorization: Bearer JOB_SECRET`, timing-safe check), `npm run jobs <name>`, or automatically via the `jobs` container (`docker/jobs-loop.sh`):

- `queue` — drains `job_queue` (`FOR UPDATE SKIP LOCKED`, emails & `sharp` photo resizing)
- `dispatch-messages` (1m) — sends due `scheduled_messages` with live consent, quiet-hours (customer timezone), frequency cap, budget, STOP, and `sending_paused` guards
- `order-escalation` (1m) — flags unacknowledged orders after `order_ack_timeout_seconds` (90s) and emits alerts
- `expire-vouchers` (hourly) — marks expired vouchers + writes audit rows
- `activate-scheduled` (daily) — activates scheduled vouchers when `valid_from` is reached
- `daily-birthday` (09:00 local) — issues birthday vouchers in customer/restaurant timezone (opt-in only, handles Feb 29)
- `data-retention-cleanup` (daily) — anonymizes inactive customers past retention window

---

## 7. Security & Verification

- **`service_role` isolation:** `scripts/check-no-service-role-leak.mjs` runs on every `npm run build`, and `eslint.config.mjs` blocks any `NEXT_PUBLIC_*SERVICE_ROLE*` reference.
- **RLS-first Postgres:** Enabled on all tables (`0002_rls.sql`, `0004_job_queue.sql`, `0006_phase0_foundation.sql`); zero `anon` read policies on PII (`customers`, `vouchers`, `orders`, `consents`, `otp_requests`, `staff_users`, `audit_log`, `data_requests`, `alert_events`).
- **Tests:**
  ```bash
  npm run lint        # ESLint + service_role leak rule
  npm run typecheck   # TypeScript strict check
  npm test            # Vitest (19 files, 174 unit & concurrency/authz tests)
  npm run build       # Leak check + Next.js production build
  npm run test:e2e    # Playwright mobile en/ar/fr full journey (requires running app + seeded DB)
  ```

---

## 8. Project Structure

```text
src/app                 Next.js App Router (customer + /staff + /admin + /dev + /api)
src/components          Shared UI, MenuClient, AiChat, QrCode, staff/ (StaffShell, AdminNav, OrderCard)
src/lib/domain          Pure tested business logic (voucher, pricing, messaging, orders, otp, time, locale, walletLink, tableToken)
src/lib/staff           Role permission matrix (permissions.ts) + PIN/Supabase Auth (auth.ts)
src/lib/providers       WhatsApp, SMS, Email, AI, RateLimiter, Analytics + mocks
src/lib/messaging       Templates + idempotent send-guarded dispatcher
src/lib/gift            OTP flow + welcome gift claim
src/lib/vouchers        Staff redemption + referral rewards
src/lib/orders          Server-side order creation & pricing
src/lib/jobs            DB job queue handlers (email, photo-resize)
src/jobs                Cron jobs + CLI runner
supabase/migrations     0001_init.sql .. 0006_phase0_foundation.sql
supabase/seed.sql       Demo restaurant, tables, menu, staff/owner accounts
docker/                 Entrypoint, jobs loop, Postgres init, Nginx gateway config
tests/e2e               Playwright E2E journey
docs/                   COMPLIANCE_CHECKLIST, DEPLOYMENT, MIGRATION_PLAN, PILOT_CHECKLIST, SCALING, SECURITY_REVIEW, WHATSAPP_TEMPLATES
```

---

## 9. Before Going to Production (Pilot Checklist)

1. Set `ENABLE_DEV_OUTBOX=false`, `SHOW_DEMO_QR=false`, and remove `ALLOW_DEMO_CREDENTIALS=true`.
2. Generate `>= 32`-char random secrets for `TABLE_TOKEN_SECRET`, `WALLET_LINK_SECRET`, `OTP_PEPPER`, `IP_HASH_SALT`, `SESSION_SECRET`, `JOB_SECRET`, `POSTGRES_PASSWORD`, `SUPABASE_JWT_SECRET`, and regenerate Supabase anon/service keys.
3. Replace or deactivate the seeded demo PINs (`Staff/1234`, `Admin/admin1234`).
4. Configure real providers (Anthropic, Meta WhatsApp Cloud API + approved templates, HTTP SMS, Resend email, Upstash Redis) and serve behind HTTPS.
5. Run `npm run test:e2e` against the running Docker/Supabase stack and review legal copy per [docs/COMPLIANCE_CHECKLIST.md](docs/COMPLIANCE_CHECKLIST.md) and [docs/PILOT_CHECKLIST.md](docs/PILOT_CHECKLIST.md).
