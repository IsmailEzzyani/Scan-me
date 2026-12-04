# TableGift — Backend **Graphic Design** & How It Runs

> **Design graphique du backend et comment il tourne.** This file is the **visual map of the backend**: system context, deployment topology, layered architecture, runtime request flows (sequence diagrams), the **database ER model**, **state machines** (voucher / order / message / job / referral), the **background-job scheduler**, **security & privacy** wiring, and exactly **how it runs** (commands, env, Docker, CI, providers). It changes no code.
>
> **Companion.** `PROJECT_OVERVIEW.md` = complete file inventory + rules. `README.md` / `Prompt.md` = product spec. `docs/SCALING.md`, `docs/DEPLOYMENT.md`, `docs/SECURITY_REVIEW.md`, `docs/COMPLIANCE_CHECKLIST.md`, `docs/MIGRATION_PLAN.md`, `docs/WHATSAPP_TEMPLATES.md`, `docs/PILOT_CHECKLIST.md` = deep dives.
>
> **Diagram format.** All diagrams are **[Mermaid](https://mermaid.js.org)** (rendered by GitHub/GitLab/Markdown viewers; no image assets needed — the "graphic design" is version-controlled text). Color/visual theme of the **app itself** (not the diagrams): Tailwind + HSL CSS vars, brand `#c2410c`, dark-ready `darkMode:class`, RTL; see `src/app/globals.css`, `tailwind.config.ts`, `public/manifest.webmanifest`. The backend is **TypeScript + Supabase Postgres**; the only SQL is in `supabase/migrations/*.sql`.

---

## Table of contents

1. [One-screen summary](#1-one-screen-summary)
2. [System context](#2-system-context)
3. [Deployment topology — how it runs](#3-deployment-topology--how-it-runs)
4. [Backend layering & module map](#4-backend-layering--module-map)
5. [Runtime request flows (sequence diagrams)](#5-runtime-request-flows-sequence-diagrams)
6. [Data model (ER diagram)](#6-data-model-er-diagram)
7. [State machines](#7-state-machines)
8. [Background jobs & scheduling](#8-background-jobs--scheduling)
9. [Retention / messaging pipeline](#9-retention--messaging-pipeline)
10. [Security & privacy architecture](#10-security--privacy-architecture)
11. [How it runs (operator guide)](#11-how-it-runs-operator-guide)
12. [Provider matrix (mock → real)](#12-provider-matrix-mock--real)
13. [Scaling notes](#13-scaling-notes)

---

## 1. One-screen summary

```
                         TableGift backend — one picture

        ┌───────────────────────────────────────────────────────────────────────┐
        │  CLIENTS (no secrets; HTTPS; no PII logs)                              │
        │  Guest mobile web  ·  Staff board  ·  Admin  ·  Meta webhook  ·  cron │
        └───────────────┬───────────────────────────────────┬──────────────────┘
                        │ HTTPS / SSE                        │ POST (signed)
                        ▼                                    ▼
        ┌───────────────────────────────────────────────────────────────────────┐
        │  Next.js 15 App Router  (Node 22, TypeScript only)  — STATELESS         │
        │  ┌───────────────┐   ┌────────────────────────┐   ┌─────────────────┐  │
        │  │ src/app pages │   │  /api routes (server)  │   │  jobs (tsx CLI  │  │
        │  │ (React 19,    │   │  zod · signed tokens · │   │  + POST          │  │
        │  │  next-intl,   │   │  requireStaff ·        │   │  /api/jobs)    │  │
        │  │  RTL)         │   │  rate limit ·          │   │                │  │
        │  └───────────────┘   │  service_role only     │   └─────────────────┘  │
        │                      └───────────┬────────────┘                        │
        │  ┌───────────────────────────────▼──────────────────────────────────┐  │
        │  │  src/lib                                                          │  │
        │  │  domain (PURE, tested) · gift · orders · vouchers · messaging ·   │  │
        │  │  staff · providers · db · queue · cache · session · env · http ·  │  │
        │  │  logging                                                          │  │
        │  └───────────────┬───────────────────────────────┬─────────────────┘  │
        └──────────────────┼───────────────────────────────┼───────────────────┘
                           ▼                               ▼
        ┌──────────────────────────────┐   ┌──────────────────────────────────┐
        │  Supabase Postgres 15         │   │  External providers (mock→real)  │
        │  schema 0001 · RLS 0002 ·     │   │  WhatsApp Cloud · SMS · Resend   │
        │  pg_cron 0003 · job_queue     │   │  Anthropic Claude · PostHog ·    │
        │  0004 · service_role server   │   │  Upstash Redis · sharp · Supabase│
        │  Realtime · Auth (GoTrue)     │   │  Realtime/Auth · Storage/CDN     │
        └──────────────────────────────┘   └──────────────────────────────────┘
                                                       ▲
                                                       │ optional scheduler ticks
        ┌──────────────────────────────────────────────────────────────────────┐
        │  BACKGROUND JOBS (separate worker / jobs-loop / pg_cron / CLI)       │
        │  dispatch-messages 1m · order-escalation 1m · expire-vouchers hourly │
        │  activate-scheduled daily · daily-birthday 09:00 · data-retention    │
        │  + generic job_queue worker (email / photo-resize / …)               │
        └──────────────────────────────────────────────────────────────────────┘
```

- **Stateless web tier.** No in-memory session needed for correctness. All truth in **Postgres**; cache + rate-limit in **shared Redis** (or per-process fallbacks for one instance); jobs **separate**; **everything idempotent**.
- **Pure domain core.** `src/lib/domain/*` has **no I/O** and is unit-tested; I/O services take a `SupabaseClient`.
- **One restaurant**, `restaurant_id` on **every** row. **Money = integer minor units.** **UTC in DB; restaurant tz for display/scheduling.** **No PII in logs/analytics/staff messages.**

---

## 2. System context

```mermaid
flowchart TB
    %% ---------- Actors ----------
    GUEST["Guest / diner<br/>(mobile web, en/ar/fr, RTL)"]
    STAFF["Staff<br/>(order board, redemption)"]
    ADMIN["Admin<br/>(menu, QR, customers, vouchers,<br/>referrals, messages, analytics, settings, audit)"]
    META["Meta WhatsApp Cloud API<br/>(webhooks in, template sends out)"]
    CRON["Scheduler<br/>(docker jobs-loop / pg_cron / external)"]

    %% ---------- System under design ----------
    TG["<b>TableGift backend</b><br/>Next.js 15 + TS server routes + src/lib<br/>stateless · signed tokens · zod · service_role · RLS"]
    CLIENT["TableGift web client<br/>(React 19, next-intl, Tailwind RTL)<br/><i>no secrets in browser</i>"]

    %% ---------- Backing services ----------
    PG[("Supabase Postgres 15<br/>RLS · Realtime · pgcrypto<br/>schema 0001-0004 + seed")]
    AUTH["Supabase Auth / GoTrue<br/>(staff login, anon realtime)"]
    REDIS[("Upstash Redis<br/>cache + rate limit (optional)")]
    AI["Anthropic Claude API<br/>(AI waiter, admin draft translation)"]
    SMS["SMS provider<br/>(HTTP, fallback)"]
    EMAIL["Email provider<br/>(Resend, gift code, queue)"]
    PH["PostHog<br/>(no-PII analytics, optional)"]
    CDN["CDN / Supabase Storage<br/>(menu photos, variants via sharp)"]

    GUEST --> CLIENT
    STAFF --> CLIENT
    ADMIN --> CLIENT
    CLIENT <-->|"HTTPS JSON / SSE<br/>POST /api/*, GET"| TG
    CLIENT -.->|"Realtime orders<br/>(+ polling backup)"| PG

    META -->|"GET verify · POST inbound + status<br/>X-Hub-Signature-256"| TG
    TG -->|"send template / text<br/>(WhatsApp first)"| META
    CRON -->|"POST /api/jobs/[name]<br/>Bearer JOB_SECRET"| TG

    TG -->|"service_role (server-only)"| PG
    TG -->|"anon key"| AUTH
    AUTH --> PG
    TG <--> REDIS
    TG -->|"messages.create<br/>(tool use, prompt cache)"| AI
    TG -->|"SMS fallback"| SMS
    TG -->|"email (queue + drain)"| EMAIL
    TG -.->|"capture no-PII"| PH
    TG -.-> CDN
    PG -.->|"pg_cron + pg_net (optional)"| TG
```

**Actor notes.** Customers never authenticate with a password; access to their own data is via **short-lived signed tokens** (table / wallet / verified-phone) and **server-side restaurant scoping**. Staff authenticate with **PIN** or **Supabase Auth**. **Anonymous browser keys are never privileged**; `service_role` is **server-only**.

---

## 3. Deployment topology — how it runs

### 3.1 Local development (no real providers)

```mermaid
flowchart LR
    DEV["npm run dev<br/>(Next.js :3000)"]
    SB["Supabase local (Docker)<br/>supabase start<br/>API :54321 · DB :54322 · Studio :54323"]
    SEED["supabase db reset<br/>0001→0004 + seed.sql<br/>(casa · 6 tables · staff/admin)"]
    DEV -->|"SUPABASE_URL=http://127.0.0.1:54321<br/>anon + service_role"| SB
    SB --- SEED
    DEV -.->|"mock WhatsApp/SMS/AI/email<br/>in-memory rate limit + cache"| MOCKS["no real credentials"]
```

### 3.2 Docker Compose — all-in-one stack

```mermaid
flowchart TB
    subgraph COMPOSE["docker compose up --build"]
        direction TB
        DB[("db · supabase/postgres:15.1.0.117<br/>:54322→5432 · pg_isready<br/>mounts 0001+0002+seed + zz-init<br/>JWT_SECRET · POSTGRES_*")]
        REST["rest · postgrest:v12.2.3<br/>schema public · anon"]
        AUTH["auth · supabase/gotrue:v2.164.0<br/>:9999 · auth schema · autoconfirm"]
        GW["gateway · nginx:1.27-alpine<br/>:54321 · /rest/v1 · /auth/v1 · /health"]
        APP["app · built Dockerfile<br/>:3000 · NODE_ENV=production<br/>SUPABASE_URL=http://gateway:54321<br/>keys · providers · secrets<br/>/api/health healthcheck"]
        JOBS["jobs · same image, command=jobs<br/>docker/jobs-loop.sh<br/>JOBS_TARGET_URL=http://app:3000<br/>JOB_SECRET · RESTAURANT_TIMEZONE"]
    end
    DB --> REST
    DB --> AUTH
    REST --> GW
    AUTH --> GW
    GW --> APP
    APP --> DB
    APP --> GW
    JOBS -->|"POST /api/jobs/* Bearer JOB_SECRET"| APP
    JOBS -.->|"wait /api/health"| APP
    PGDATA[("pgdata volume")] --- DB
```

### 3.3 Container image (`Dockerfile`, `node:22-alpine`, `tini`, non-root `nextjs`)

```mermaid
flowchart LR
    BASE["base"] --> DEPS["deps<br/>npm ci"]
    BASE --> PROD["prod-deps<br/>npm ci --omit=dev + tsx"]
    DEPS --> BUILDER["builder<br/>npm run build<br/>NEXT_PUBLIC_* args"]
    BUILDER --> RUNNER["<b>runner</b><br/>.next · public · messages · src<br/>supabase · docker · tsconfig<br/>curl · pg16-client · tini<br/>EXPOSE 3000 · /api/health"]
    PROD --> RUNNER
    RUNNER --> EP["ENTRYPOINT tini → docker/entrypoint.sh"]
    EP --> MODES{"arg"}
    MODES -->|"web (default)"| WEB["next start<br/>(+ jobs-loop if ENABLE_JOBS_SCHEDULER=true)"]
    MODES -->|"jobs"| JL["docker/jobs-loop.sh"]
    MODES -->|"all"| BOTH["next start + jobs-loop"]
    MODES -->|"*"| RAW["exec command as-is"]
```

### 3.4 Production scaling ladder (see `docs/SCALING.md`)

```mermaid
flowchart LR
    ONE["One server<br/>app + DB + files"] --> SEP["Separate DB machine<br/>(already: Supabase)"]
    SEP --> LB["Load balancer<br/>+ N stateless app instances<br/>sticky sessions NOT required"]
    LB --> REDIS[("shared Upstash Redis<br/>cache + rate limit")]
    LB --> WORK["separate JOB worker(s)<br/>claim_jobs SKIP LOCKED"]
    LB --> REP[("read replica(s)<br/>SUPABASE_READ_REPLICA_URL<br/>reads vs writes")]
    REP --> SHARD["shard by restaurant_id<br/>(single restaurant today)"]
    LB --> CDN["CDN + object storage<br/>menu photos + photo-resize"]
```

---

## 4. Backend layering & module map

```mermaid
flowchart TB
    subgraph EDGE["Edge / transport"]
        NEXT["Next.js App Router<br/>secure headers · no poweredByHeader · CSP"]
        ROUTES["src/app/api/**/route.ts<br/>HTTP verbs · zod · rate limit · auth"]
    end

    subgraph SERVICES["Service layer (src/lib) — server-only, I/O"]
        GIFT["gift/<br/>claim.ts · otp.ts"]
        ORDERS["orders/<br/>createOrder.ts"]
        VOUCH["vouchers/<br/>redeem.ts · referral.ts"]
        MSG["messaging/<br/>dispatch.ts · templates.ts"]
        AI["ai/<br/>chat.ts"]
        STAFF["staff/<br/>auth.ts"]
        QUEUE["queue.ts · jobs/*<br/>job_queue + handlers"]
        SESS["session.ts<br/>signed table token + sessions"]
        DB["db/<br/>supabase.ts · restaurant.ts"]
        PROV["providers/<br/>WhatsApp · SMS · Email · AI ·<br/>RateLimit · Analytics (mock→real)"]
        CROSS["http.ts · env.ts · logging.ts · cache.ts"]
    end

    subgraph PURE["Pure domain (src/lib/domain) — NO I/O · unit-tested"]
        DOM["types · config · voucher · pricing · orders · messaging ·<br/>retention · otp · phone · phoneVerification · tableToken ·<br/>walletLink · codes · money · locale · time · ai"]
    end

    subgraph DATA["Data"]
        SB[("Supabase Postgres<br/>RLS · Realtime · service_role")]
    end

    NEXT --> ROUTES --> SERVICES
    SERVICES --> PURE
    SERVICES --> DATA
    PROV --> EXT["External APIs<br/>Meta · SMS · Resend · Anthropic · PostHog · Upstash"]
    DB --> SB
```

**Frontend (not part of backend runtime but calls it):** `src/app/*` pages + `src/components/*`, `next-intl`, `tg_session/tg_staff/tg_wallet/tg_referral`, `AppShell`, `MenuClient`, `AiChat`, `OrderCard`, `QrCode`. Client **never** receives secrets; prices it shows are **re-displayed**, **re-computed on the server** for orders.

**Service responsibilities:**

- `session.ts` — verify `TABLE_TOKEN_SECRET` HMAC; `isTableTokenCurrent` (`active` + `token_version` + restaurant match); create + re-validate `sessions`.
- `gift/claim.ts` — `claimCustomer` (consent; OTP proof; duplicate; consents; referral; **welcome gift**; transactional delivery; marketing reminders; wallet link).
- `gift/otp.ts` — `startOtp` / `verifyOtpCode` (hashed; rate-limited; SMS fallback; **verified-phone proof**).
- `orders/createOrder.ts` — `createOrder` (session re-check; **re-price**; idempotency; **`next_order_number()`**; snapshots; **staff no-PII notify** + SMS fallback; feedback scheduling).
- `vouchers/redeem.ts` — `redeemVoucher` (staff-only; re-check; **one-per-bill**; **optimistic concurrency**; audit; **hard rule 9 trigger**; +2h invite).
- `vouchers/referral.ts` — `registerReferral` / `issueReferralReward` / `adminApproveReferral` (**anti-abuse**; **cap**; **hard rule 9**).
- `messaging/dispatch.ts` — `dispatchDueMessages` (guards; **`message_log`**; SMS fallback; cancellation; `message_sent`; `monthly_budget_exceeded`).
- `messaging/templates.ts` — 11 en/ar/fr templates; `renderTemplate`.
- `ai/chat.ts` — `runChat` (agentic ≤4 rounds; **allowlist**; **no price/voucher powers**; explicit confirm; `createOrder`; session caps; fallback).
- `queue.ts` + `jobs/handlers.ts` + `jobs/emailQueue.ts` — **`job_queue`**; `claim_jobs SKIP LOCKED`; retry/dead-letter; `email`; `photo-resize`; `dispatch-message`; `enqueueEmail`/`drainLocal`.
- `db/supabase.ts` — `adminClient` (**service_role; server-only**); `anonClient`; `readReplicaClient`.
- `db/restaurant.ts` — `getRestaurant`; `resolveConfig`; cache 30 s; `googleReviewUrl`.
- `providers/*` — factory + **mock→real**; `verifyWhatsAppSignature`; `verifyWebhookChallenge`; `hashIp`.
- `staff/auth.ts` — PIN sha256; HMAC staff token (12 h); `requireStaff` (**staff|admin**; Supabase Auth fallback; restaurant-scoped).
- `env.ts`, `http.ts`, `logging.ts`, `cache.ts`, `utils.ts`.

---

## 5. Runtime request flows (sequence diagrams)

> All DB writes go through **`adminClient()` service-role** with explicit server checks; **RLS** still guards any `anonClient` use. All responses are JSON via `src/lib/http`; **zod** validates input; errors never leak PII.

### 5.1 QR scan → session

```mermaid
sequenceDiagram
    autonumber
    participant G as Guest phone
    participant W as Next.js /r/[slug]/t/[token]
    participant API as POST /api/session
    participant DB as Supabase Postgres

    G->>W: scan QR
    W->>API: {slug, token, locale, fingerprint}
    API->>API: verifyTableToken(token, TABLE_TOKEN_SECRET)<br/>timingSafeEqual · base64url payload
    API->>DB: restaurants WHERE slug
    API->>DB: tables WHERE id = token.table_id
    API->>API: isTableTokenCurrent (active + token_version match + restaurant match)
    alt invalid / revoked
        API-->>W: 400 invalid_or_revoked_token
        W-->>G: "Please ask your waiter for help."
    else valid
        API->>DB: INSERT sessions (table, locale, device_fingerprint hashed IP, cart '[]')
        API->>DB: INSERT events 'scan' (no PII)
        API-->>W: ValidatedSession {sessionId, restaurantId, tableId, tableNumber, locale, customerId:null}
        W->>G: store tg_session, show gift offer (menu NOT blocked)
    end
```

### 5.2 Gift claim + OTP (hard rules 2, 3, 10)

```mermaid
sequenceDiagram
    autonumber
    participant G as Guest
    participant API as Next.js API
    participant P as Provider (WA/SMS)
    participant DB as Supabase Postgres

    G->>API: POST /api/gift/start {sessionId, phone, channel?}
    API->>API: validateSession, normalizePhone E.164, rate-limit phone+IP+session
    API->>P: send otp_verify (authentication template), SMS fallback, explicit SMS option
    API->>DB: INSERT otp_requests (code_hash=sha256(salt:code:pepper), salt, expires=+5m, attempts=0, max=3)
    API->>DB: events 'otp_sent' (no PII), NOTE code not logged/returned
    API-->>G: {ok, cooldownSeconds}

    G->>API: POST /api/gift/verify-otp {sessionId, phone, code}
    API->>DB: latest unconsumed otp_requests, verifyOtp (timingSafeEqual, expired, max_attempts, consumed)
    API->>DB: attempts++ on invalid, consumed_at on success, events 'otp_verified'
    API->>API: signVerifiedPhone(phone, restaurant, SESSION_SECRET, 600s)
    API-->>G: {ok, verifiedToken}

    G->>API: POST /api/gift/claim {sessionId, verifiedToken, name, phone, email,<br/>birthdayDay, birthdayMonth, acceptTerms, marketingConsent, referralCode, policyVersion, deviceFingerprint}
    API->>API: acceptTerms REQUIRED, verify verifiedToken, phone match,<br/>rate-limit, normalize, birthday 1-31/1-12
    API->>DB: find existing customer by phone OR email (deleted_at IS NULL)
    API->>DB: INSERT/UPDATE customers (phone_verified_at, birthday day+month, referral_code,<br/>NO year, birthday locked, hard rule 10)
    API->>DB: INSERT consents (service all channels, marketing wa+sms if granted,<br/>granted_at, source, policy_version, ip_hash)
    API->>DB: UPDATE sessions.customer_id, registerReferral if referralCode (anti-abuse, hard rule 9 later)
    alt existing welcome gift (scheduled/active)
        API-->>G: giftStatus 'existing'
    else already consumed
        API-->>G: giftStatus 'already_consumed'
    else issue welcome gift
        API->>DB: INSERT vouchers welcome_gift free_item GIFT-XXXX-XXX<br/>scheduled|active, valid_from next local midnight+1, expires issue+15, rules
        API->>DB: audit_log 'voucher.create', events 'gift_issued'
        API->>P: transactional gift_code_delivery (WhatsApp) — no marketing needed, no promo
        API->>DB: message_log, enqueue email job + drainLocal (gift_code_delivery, wallet_url)
        opt marketing consent
            API->>DB: scheduled_messages gift_reminder_1 (D+5) + gift_reminder_2 (D+12) (guards at send time)
        end
        API-->>G: {voucher, walletUrl (signed HMAC 30d), giftStatus 'issued'}
    end
```

### 5.3 Order placement (hard rules 3, 4) + staff ack + escalation

```mermaid
sequenceDiagram
    autonumber
    participant G as Guest
    participant API as POST /api/orders
    participant LIB as createOrder
    participant DB as Supabase Postgres
    participant WA as WhatsApp (staff)
    participant SMS as SMS fallback
    participant BOARD as Staff board / Realtime

    G->>API: {sessionId, lines[{item_id,quantity,notes}], notes, hasAllergy, idempotencyKey}<br/>NOTE: any prices/totals from client IGNORED
    API->>API: validateSession (active, table match), rate-limit 10/300s
    LIB->>DB: duplicate guard idempotency_key (+ unique session+key) -> return existing
    LIB->>DB: re-verify session + table match
    LIB->>DB: load authoritative menu_items + translations (restaurant)
    LIB->>LIB: priceCart SERVER-SIDE (reject unknown/unavailable/bad qty, integer minor units)
    LIB->>DB: allergy detection (notes + flag), currency
    LIB->>DB: rpc next_order_number(p_restaurant_id) atomic
    LIB->>DB: INSERT orders (status 'new', subtotal, snapshots) + order_items
    LIB->>WA: staff_new_order utility to 1-3 staff numbers — NO customer PII,<br/>order#, table, items, notes, allergy, 'OK n'
    LIB->>SMS: SMS fallback if WA fails + SMS_FALLBACK_ENABLED
    LIB->>DB: order_notifications, events 'order_submitted', audit on later changes
    LIB->>DB: scheduled_messages feedback_request +45m (marketing, guards at send time, customer only)
    API-->>G: {ok, orderId, number, subtotal}
    BOARD-->>G: live kitchenView (Supabase Realtime + 3s polling GET /api/orders/[id], public-safe no PII)

    par staff acknowledgement (two equivalent paths)
        BOARD->>API: POST /api/staff/orders/[id]/status {status:'acknowledged'}<br/>(requireStaff, sets acknowledged_at, clears needs_attention, order_notifications ack, audit, event)
    and inbound WhatsApp
        WA->>API: POST /api/webhooks/whatsapp inbound OK n / تم n / REÇU n<br/>(signature-verified, from a staff number, idempotent, parseAcknowledgement)
        API->>DB: orders status='acknowledged', order_notifications ack, event 'order_acknowledged'
    end

    Note over API,DB: order-escalation job every 1m: if status='new' and not acknowledged<br/>and now - submitted_at >= 90s and not already escalated -><br/>resend same number + ALERT second number + needs_attention + event 'order_escalated'<br/>(guest shown please_call_waiter fallback). hard: no PII in messages.
```

### 5.4 Voucher redemption (staff-only) + referral reward (hard rule 9)

```mermaid
sequenceDiagram
    autonumber
    participant ST as Staff
    participant API as POST /api/staff/redeem
    participant LIB as redeemVoucher
    participant DB as Supabase Postgres

    ST->>API: GET /api/staff/redeem?code=... (preview, requireStaff) -> offer, validity, rules, customer first name
    ST->>API: POST {code, billTotalMinor, billRef} (Authorization Bearer staff token, requireStaff 'staff')
    API->>LIB: restaurant scope from staff, oneVoucherPerBill from config
    LIB->>LIB: normalizeVoucherCode
    LIB->>DB: vouchers WHERE code, check bill_ref not already used on redeemed voucher (one per bill)
    LIB->>LIB: checkRedeemable (not_found/void/already_redeemed/expired/not_yet_valid/wrong_restaurant/one_per_bill_conflict,<br/>effectiveStatus valid_from/expires_at)
    LIB->>DB: UPDATE vouchers SET redeemed... WHERE id AND status=prev (optimistic concurrency) -> already_redeemed if 0 rows
    LIB->>DB: audit_log 'voucher.redeem', events 'voucher_redeemed'
    opt type = welcome_gift
        LIB->>DB: referrals WHERE friend_id -> issueReferralReward<br/>(HARD RULE 9: only after friend's welcome gift redeemed by staff,<br/>friendGiftRedeemed, cap 5/90d, anti-abuse admin approval, REF-, 10%, 30d)
        LIB->>DB: scheduled_messages referral_invite +2h (to guest, marketing, guards at send time)
        LIB->>DB: scheduled_messages referral_reward (to referrer, marketing, guards at send time)
    end
    API-->>ST: {ok, voucher}
```

### 5.5 Retention / messaging dispatch (every minute)

```mermaid
sequenceDiagram
    autonumber
    participant SCH as Scheduler / jobs-loop / pg_cron
    participant API as POST /api/jobs/dispatch-messages
    participant D as dispatchDueMessages
    participant DB as Supabase Postgres
    participant WA as WhatsApp
    participant SMS as SMS
    participant EM as Email

    SCH->>API: Bearer JOB_SECRET
    API->>D: runDispatchMessages
    D->>DB: scheduled_messages WHERE status='scheduled' AND scheduled_for <= now ORDER BY scheduled_for LIMIT 100
    loop each due message
        D->>DB: restaurant + customer + consents + message counts
        D->>D: cancellation check (gift reminders if voucher redeemed/expired/void,<br/>feedback if already given, marketingNoLongerApplicable)
        D->>D: evaluateSendGuards<br/>(suppression, transactional vs marketing, per-channel consent,<br/>quiet hours 09-21 -> RESCHEDULE, freq cap 4/30d -> suppress,<br/>monthly budget -> HOLD + alert, WhatsApp first + SMS fallback)
        alt reschedule
            D->>DB: update scheduled_for
        else hold
            D->>DB: status='held', events 'monthly_budget_exceeded'
        else suppress
            D->>DB: status='suppressed'
        else send
            D->>DB: message_log 'queued' (provider, template, category, idempotency)
            D->>WA: sendTemplate (en/ar/fr, sanitized params, no line breaks)
            alt not_on_whatsapp + SMS fallback + consent
                D->>SMS: send rendered body, message_log sms ':sms'
            end
            D->>DB: message_log sent/failed + provider_message_id + error,<br/>status sent|failed, events 'message_sent'
            Note over WA,DB: later webhook updates message_log + order_notifications:<br/>sent/delivered/read/failed, delivered_at/read_at
        end
    end
    Note over EM: email channel for gift code uses job_queue (email handler),<br/>marketing email handled at gift layer, dispatcher email path marked supported
    API-->>SCH: {ok, job, result{processed,sent,rescheduled,suppressed,held,failed}}
```

### 5.6 WhatsApp webhook (Meta) — inbound + status + opt-out

```mermaid
sequenceDiagram
    autonumber
    participant META as Meta WhatsApp
    participant WH as /api/webhooks/whatsapp
    participant DB as Supabase Postgres

    META->>WH: GET hub.mode=subscribe hub.verify_token hub.challenge
    WH-->>META: challenge (if verify token matches) / 403
    META->>WH: POST raw body + X-Hub-Signature-256
    WH->>WH: verifyWhatsAppSignature(rawBody, header, WHATSAPP_APP_SECRET)<br/>timingSafeEqual, required when secret set, mock mode skips
    alt invalid signature
        WH-->>META: 401
    else ok
        WH->>WH: JSON parse, malformed -> 200 ok (avoid retries)
        WH->>DB: STATUSES: update message_log + order_notifications<br/>(sent/delivered/read/failed, delivered_at/read_at, read->delivered for orders)
        WH->>DB: INBOUND dedupe by provider_message_id (message_log 'inbound')
        alt sender is staff number
            WH->>DB: parseAcknowledgement OK n/تم n/REÇU n -> orders acknowledged + notif ack + event<br/>(idempotent, skip already acknowledged)
        else customer
            WH->>DB: if isOptOutKeyword (STOP/UNSUBSCRIBE/ARRET/ARRÊT/إيقاف/إلغاء الاشتراك):<br/>revoke marketing consents, suppressed=true, cancel pending marketing, event 'opt_out',<br/>send ONE confirmation (WA then SMS), transactional unaffected
        end
        WH-->>META: 200 {ok:true} always (stop retries after recording)
    end
```

### 5.7 AI chat (`POST /api/chat`, SSE) — hard rules 3, 6, 7

```mermaid
sequenceDiagram
    autonumber
    participant G as Guest
    participant API as /api/chat
    participant RUN as runChat
    participant AI as Anthropic (or Mock)
    participant DB as Supabase Postgres

    G->>API: {sessionId, message, history[], confirmed?} (zod, ≤2000, ≤100 history)
    API->>API: validateSession, rate-limit 30/60s session + 60/60s IP, event 'chat_started'
    RUN->>DB: restaurant config, session, checkSessionLimits (40 msgs / 50000 tokens) -> limit_reached
    RUN->>DB: load menu (available, approved translations, localized, prices from DB)
    RUN->>RUN: buildRuntimeSystemPrompt (restaurant, table, locale, menu_json, boundaries,<br/>no invented, no price/voucher changes, untrusted, no prompt reveal, allergen disclaimer)
    RUN->>DB: load sessions.cart
    loop agentic rounds ≤ 4
        RUN->>AI: messages.create (model, max_tokens 1024, system cache_control ephemeral,<br/>tools AI_TOOLS, tool_results trailing user)
        AI-->>RUN: text + tool_use calls
        loop each tool call
            RUN->>RUN: isForbiddenTool -> reject (allowlist, AI_FORBIDDEN_CAPABILITIES)<br/>ALLOWED: search_menu,get_item,add_to_cart,remove_from_cart,view_cart,submit_order,get_my_offers
            alt submit_order
                RUN->>RUN: explicit confirmation (confirmed flag OR affirmative in previous user turn) + non-empty cart
                RUN->>DB: createOrder (SERVER re-price, same pipeline as 5.3) , cart cleared
            end
            alt get_my_offers
                RUN->>DB: own active vouchers read-only, no create/change
            end
        end
    end
    RUN->>DB: save sessions.cart, chat_messages (no PII beyond guest text, no system prompt),<br/>events 'chat_message' (no PII), ai_messages_used/tokens
    Note over RUN,G: ANY provider error -> friendly fallback, classic menu + manual cart still work (hard rule 5)
    API->>G: SSE text/event-stream<br/>data reply / cart / order_submitted / limit_reached / fallback / done
```

### 5.8 Staff authentication

```mermaid
sequenceDiagram
    autonumber
    participant S as Staff/Admin
    participant API as /api/staff/login
    participant DB as Supabase Postgres

    alt PIN
        S->>API: POST {name, pin}, rate-limit 5/300s
        API->>DB: staff_users WHERE name AND active, sha256(pin_salt + ':' + pin) vs pin_hash (timingSafeEqual)
        API-->>S: {token: signStaffToken(...12h, HMAC SESSION_SECRET), principal{role staff|admin}}
    else Supabase Auth
        S->>API: Authorization Bearer <supabase access token> (GoTrue /auth/v1)
        API->>DB: auth.getUser(token), staff_users WHERE auth_user_id AND active
    end
    Note over API: requireStaff(req, db, minRole) on every staff/admin route,<br/>roleRank admin=2 staff=1, restaurant-scoped, signed token takes precedence
    Note over API: admin routes require 'admin', reads never cross restaurant_id
```

### 5.9 Background job tick (scheduler → API → job)

```mermaid
sequenceDiagram
    autonumber
    participant SCH as jobs-loop.sh / pg_cron / external
    participant API as POST /api/jobs/[name]
    participant JOB as src/jobs/* (pure I/O over DB + providers)
    participant DB as Supabase Postgres

    SCH->>API: POST {Authorization Bearer JOB_SECRET}, every 60s loop / cron schedule
    API->>API: token === JOB_SECRET else 401, name in JOBS else 404
    API->>JOB: job(new Date())
    JOB->>DB: adminClient service_role, read + write, events, audit, scheduled_messages, vouchers
    JOB->>DB: (queue jobs) rpc claim_jobs(p_type,p_limit,p_worker) SKIP LOCKED,<br/>handler, done | retry backoff | dead
    API-->>SCH: {ok, job, result}
```

---

## 6. Data model (ER diagram)

> **Supabase Postgres 15.** `supabase/migrations/0001_init.sql` (23 tables) + `0004_job_queue.sql` (`job_queue`; 24 total). **`restaurant_id` on every table.** **UTC `timestamptz`.** **Integer minor units** money. **Birthday `day`+`month` only.** `set_updated_at()` triggers. **RLS `0002`.** `pgcrypto`. Apply `0001→0004` then `supabase/seed.sql`.

```mermaid
erDiagram
    restaurants ||--o{ tables : "has"
    restaurants ||--o{ menu_categories : "has"
    restaurants ||--o{ menu_items : "has"
    restaurants ||--o{ customers : "has"
    restaurants ||--o{ consents : "has"
    restaurants ||--o{ otp_requests : "has"
    restaurants ||--o{ staff_users : "has"
    restaurants ||--o{ vouchers : "has"
    restaurants ||--o{ referrals : "has"
    restaurants ||--o{ sessions : "has"
    restaurants ||--o{ chat_messages : "has"
    restaurants ||--o{ orders : "has"
    restaurants ||--o{ feedback : "has"
    restaurants ||--o{ scheduled_messages : "has"
    restaurants ||--o{ message_log : "has"
    restaurants ||--o{ events : "has"
    restaurants ||--o{ audit_log : "has"
    restaurants ||--o{ order_counters : "has"
    restaurants ||--o{ job_queue : "has"

    menu_categories ||--o{ menu_category_translations : "translations"
    menu_categories ||--o{ menu_items : "contains"
    menu_items ||--o{ menu_item_translations : "translations"
    menu_items ||--o{ order_items : "referenced (restrict)"

    customers ||--o{ consents : "consents"
    customers ||--o{ vouchers : "owns"
    customers ||--o{ referrals : "referrer"
    customers ||--o{ referrals : "friend"
    customers ||--o{ sessions : "optional"
    customers ||--o{ orders : "optional"
    customers ||--o{ feedback : "optional"
    customers ||--o{ scheduled_messages : "recipient"
    customers ||--o{ message_log : "optional no-PII"
    customers }o--o| customers : "referred_by"

    staff_users ||--o{ vouchers : "redeemed_by"

    tables ||--o{ sessions : "seat"
    tables ||--o{ orders : "at table (restrict)"
    sessions ||--o{ chat_messages : "chat"
    sessions ||--o{ orders : "placed in"

    orders ||--o{ order_items : "lines"
    orders ||--o{ order_notifications : "staff notifs"
    orders ||--o{ feedback : "optional"
    sessions ||--o{ feedback : "optional"


    restaurants {
        uuid id PK
        text slug UK
        text name
        text timezone
        text currency
        text default_locale
        jsonb config
        jsonb branding
        text google_place_id
        jsonb privacy_policy
        jsonb terms
        timestamptz created_at
        timestamptz updated_at
    }
    tables {
        uuid id PK
        uuid restaurant_id FK
        text number
        int token_version
        bool active
    }
    menu_categories {
        uuid id PK
        uuid restaurant_id FK
        text name
        int sort_order
        bool active
    }
    menu_category_translations {
        uuid id PK
        uuid menu_category_id FK
        text locale
        text name
        text status
    }
    menu_items {
        uuid id PK
        uuid restaurant_id FK
        uuid category_id FK
        text name
        text description
        int price
        text photo_url
        text_array allergens
        text_array tags
        bool available
        int sort_order
        text kind
    }
    menu_item_translations {
        uuid id PK
        uuid menu_item_id FK
        text locale
        text name
        text description
        text status
    }
    customers {
        uuid id PK
        uuid restaurant_id FK
        text name
        text phone_e164
        text email
        int birthday_day
        int birthday_month
        text locale
        timestamptz phone_verified_at
        text referral_code UK
        uuid referred_by FK
        bool suppressed
        bool number_on_whatsapp
        timestamptz last_activity_at
        timestamptz deleted_at
    }
    consents {
        uuid id PK
        uuid customer_id FK
        text purpose
        text channel
        timestamptz granted_at
        timestamptz revoked_at
        text source
        text policy_version
        text ip_hash
    }
    otp_requests {
        uuid id PK
        uuid restaurant_id FK
        text phone_e164
        text code_hash
        text salt
        timestamptz expires_at
        int attempts
        int max_attempts
        timestamptz consumed_at
    }
    staff_users {
        uuid id PK
        uuid restaurant_id FK
        text role
        text name
        text pin_hash
        text pin_salt
        uuid auth_user_id
        bool active
    }
    vouchers {
        uuid id PK
        uuid restaurant_id FK
        uuid customer_id FK
        text type
        text benefit_type
        int benefit_value
        text item_ref
        text code UK
        text status
        timestamptz valid_from
        timestamptz expires_at
        jsonb rules
        text source_ref
        timestamptz redeemed_at
        uuid redeemed_by FK
        text bill_ref
        int bill_total
    }
    referrals {
        uuid id PK
        uuid restaurant_id FK
        uuid referrer_id FK
        uuid friend_id FK
        text status
        text reject_reason
        jsonb flags
    }
    sessions {
        uuid id PK
        uuid restaurant_id FK
        uuid table_id FK
        uuid customer_id FK
        text locale
        text device_fingerprint
        jsonb cart
        int ai_messages_used
        int ai_tokens_used
        timestamptz started_at
        timestamptz last_seen_at
    }
    chat_messages {
        uuid id PK
        uuid restaurant_id FK
        uuid session_id FK
        text role
        text content
        jsonb tool_calls
    }
    orders {
        uuid id PK
        uuid restaurant_id FK
        uuid session_id FK
        uuid table_id FK
        uuid customer_id FK
        int number
        text status
        int subtotal
        text notes
        bool has_allergy
        bool needs_attention
        timestamptz submitted_at
        timestamptz acknowledged_at
        text idempotency_key
    }
    order_items {
        uuid id PK
        uuid order_id FK
        uuid item_id FK
        text name_snapshot
        int unit_price_snapshot
        int quantity
        text notes
    }
    order_notifications {
        uuid id PK
        uuid order_id FK
        text staff_number_ref
        text provider_message_id
        text status
        timestamptz sent_at
        timestamptz delivered_at
        timestamptz acknowledged_at
        int retries
    }
    feedback {
        uuid id PK
        uuid restaurant_id FK
        uuid session_id FK
        uuid order_id FK
        uuid customer_id FK
        int rating
        text_array tags
        text comment
        bool private_to_manager
        bool google_clicked
    }
    scheduled_messages {
        uuid id PK
        uuid restaurant_id FK
        uuid customer_id FK
        text template_key
        jsonb params
        text channel
        timestamptz scheduled_for
        text status
        text idempotency_key UK
        text category
    }
    message_log {
        uuid id PK
        uuid restaurant_id FK
        uuid customer_id FK
        text provider
        text provider_message_id
        text template_key
        text category
        text status
        text error
        text cost_category
        text idempotency_key
        timestamptz delivered_at
        timestamptz read_at
    }
    events {
        uuid id PK
        uuid restaurant_id FK
        text name
        uuid session_id
        uuid customer_id
        jsonb properties
        timestamptz created_at
    }
    audit_log {
        uuid id PK
        uuid restaurant_id FK
        text actor
        text action
        text entity
        uuid entity_id
        jsonb diff
    }
    order_counters {
        uuid restaurant_id PK
        int last_number
    }
    job_queue {
        uuid id PK
        uuid restaurant_id FK
        text type
        jsonb payload
        text status
        timestamptz run_at
        int attempts
        int max_attempts
        text idempotency_key UK
        text last_error
        timestamptz locked_at
        text locked_by
    }
```

**Relationship notes.** `restaurants.restaurant_id` self-ref (always = id). `order_items.item_id → menu_items ON DELETE RESTRICT`; `orders.table_id → tables RESTRICT`. `customers` nullable FKs `ON DELETE SET NULL`; `restaurant_id … CASCADE`. `vouchers.redeemed_by → staff_users`. `scheduled_messages` references voucher/order ids in `params` (no FK). `events`/`message_log` `restaurant_id` nullable. `order_notifications.staff_number_ref` = **staff** number (never customer PII).

**Key constraints / indexes (0001 + 0004):** PKs; `restaurants.slug` UK; `tables(restaurant_id,number)` UK; `customers(restaurant_id,phone_e164)` UK + `(restaurant_id,email)` UK + `lower(email)` partial UK + `referral_code` UK; `menu_*_translations(entity,locale)` UK + `locale∈{en,ar,fr}` + `status∈{draft,approved}`; `vouchers.code` UK; `orders(restaurant_id,number)` UK + `(session_id,idempotency_key)` UK; `scheduled_messages.idempotency_key` UK; `order_counters.restaurant_id` PK; `job_queue.idempotency_key` partial UK; `set_updated_at` triggers. **Indexes:** `vouchers(customer_id)`, `(code)`, `(status,expires_at)`, `(restaurant_id,bill_ref) where redeemed`, **partial UK one-active-welcome** `(customer_id) where type=welcome_gift and status in (scheduled,active)`, **`(customer_id,source_ref) where type=birthday`**; `scheduled_messages(status,scheduled_for)`; `orders(restaurant_id,status,submitted_at desc)`; `order_notifications(order_id)`, `(provider_message_id)`; `message_log(customer_id,category,created_at)`, `(restaurant_id,category,created_at)`, `(provider_message_id)`; `events(name,created_at)`, `(restaurant_id,name,created_at)`; `audit_log(entity,entity_id,created_at)`; `job_queue(status,run_at)`, `(type,status)`. `next_order_number(uuid)` atomic. `claim_jobs(text,int,text)` **FOR UPDATE SKIP LOCKED**. `staff_role/is_staff/is_admin` **security definer**.

**RLS (0002):** **enabled on every table**; **deny-all default; no anon on PII**; `service_role` bypass. **Public read**: `menu_categories(active)`, `menu_category_translations(approved)`, `menu_items`, `menu_item_translations(approved)`, `restaurants`, `tables(active)`. **Staff** (`is_staff`): orders/order_items/order_notifications/vouchers/feedback/message_log/scheduled_messages (+ order scoping); `staff_feedback` staff+. **Admin** (`is_admin`): customers/consents/referrals/audit/staff_users/restaurants-update/menu mgmt/tables. **customers + vouchers have NO anon policy.** **`job_queue` service-role only.** Customer access only via **server routes + signed tokens + service_role**.

---

## 7. State machines

### 7.1 Voucher lifecycle (`src/lib/domain/voucher.ts`, jobs, redeem)

```mermaid
stateDiagram-v2
    [*] --> scheduled : created (valid_from in future)<br/>welcome_gift (next local midnight + delay)<br/>birthday (birthday start, lead days)<br/>referral/winback
    scheduled --> active : valid_from reached<br/>(activate-scheduled daily job OR effectiveStatus at check time)
    scheduled --> expired : expires_at passed (expire-vouchers hourly)
    active --> expired : expires_at passed (expire-vouchers hourly)
    scheduled --> redeemed : staff redeems while still effectively active (effectiveStatus, checkRedeemable)
    active --> redeemed : staff redeems (re-check, optimistic concurrency, one-per-bill, audit)
    scheduled --> void : admin void + reason
    active --> void : admin void + reason
    redeemed --> [*] : terminal
    expired --> [*] : terminal
    void --> [*] : terminal

    note right of scheduled
        welcome_gift timing:
        valid_from = next local midnight + gift_redeemable_from_delay_days(1)
        expires_at = issue time + gift_validity_days(15)  (NOT from valid_from)
    end note
```

**Allowed transitions:** `scheduled → active|expired|void`; `active → redeemed|expired|void`; `redeemed`, `expired`, `void` **terminal**. `effectiveStatus` computes display/redeemability from `valid_from`/`expires_at` without waiting for the job. `checkRedeemable` errors: `not_found | void | already_redeemed | expired | not_yet_valid | wrong_restaurant | one_per_bill_conflict`. **One active/scheduled `welcome_gift` per customer (and per phone + per email).** **Birthday once per calendar year.** **Referral reward only after friend's welcome gift `redeemed` (hard rule 9).** Voucher `type`: `welcome_gift|birthday|referral_reward|winback`. `benefit_type`: `free_item|percent|fixed`. `rules`: `min_spend`, `max_discount`, `requires_main_course`, `applies_to`, `free_item_ref`. `source_ref`. `redeemed_at/by`, `bill_ref`, `bill_total`. Codes `GIFT/BDAY/REF/BACK-XXXX-XXX`.

### 7.2 Order lifecycle (`src/lib/domain/orders.ts`, `createOrder`, staff, webhook)

```mermaid
stateDiagram-v2
    [*] --> new : created (server re-price, idempotency, number, staff notified, no PII)
    new --> acknowledged : staff web ack OR inbound WA 'OK n / تم n / REÇU n'<br/>(sets acknowledged_at, clears needs_attention, order_notifications ack, event, audit)
    new --> acknowledged : order-escalation does NOT change status,<br/>escalation sets needs_attention=true + resend + alert 2nd number (still 'new')
    acknowledged --> preparing : staff
    preparing --> served : staff
    new --> cancelled : staff
    acknowledged --> cancelled : staff
    preparing --> cancelled : staff
    served --> [*]
    cancelled --> [*]
    note right of new
        +90s unacknowledged 'new' -> escalation:
        resendToSameNumber + alertSecondNumber + needs_attention + guest fallback
        (status stays 'new', alreadyEscalated flag prevents repeats)
    end note
```

**Order notification lifecycle:** `pending → sent → delivered → acknowledged`, `failed`. `order_notifications`. **Guest view `kitchenView`:** `sending → sent_to_kitchen` (delivery webhook **or** board ack; `deliveredOrBoardAck`) `→ confirmed` (`acknowledged|preparing`) `→ served`, or `please_call_waiter` (`needs_attention`). **"Sent to kitchen" only after delivery webhook or board ack.** `ORDER_DELIVERY` `whatsapp|board|both`. `has_allergy`. `order_delivery`.

### 7.3 Message lifecycle (`scheduled_messages` + `message_log`; `src/lib/domain/messaging.ts`, `dispatch.ts`)

```mermaid
stateDiagram-v2
    [*] --> scheduled : insert (unique idempotency_key, category, channel, scheduled_for, params)
    scheduled --> scheduled : reschedule (quiet hours to next 09-00 window)
    scheduled --> held : monthly budget exceeded (+ monthly_budget_exceeded event, re-evaluated next runs)
    scheduled --> suppressed : no marketing consent / freq cap / not-on-WhatsApp(no SMS) / suppressed customer /<br/>not applicable (gift redeemed/expired/void, feedback already given) / cancelled on opt-out / anonymized
    scheduled --> sent : guards passed, provider sendTemplate/text ok, message_log 'sent' + provider id
    scheduled --> failed : provider error, message_log 'failed' + error
    held --> scheduled : admin / budget resets (operator re-queues, dispatcher re-evaluates)
    sent --> [*]
    failed --> [*]
    suppressed --> [*]
    note right of scheduled
        Transactional (authentication, utility) skips consent + quiet hours + freq cap, NOT suppression.
        Marketing applies ALL guards at SEND TIME (not at scheduling).
    end note
```

**`message_log` (provider truth + webhook updates):** `queued → sent → delivered → read`, `failed`; `+inbound` (dedupe); `+sms` fallback key; `provider_message_id`; `error`; `cost_category`; `idempotency_key`. **Dispatcher `message_sent` event.** **Webhook `applyStatusUpdate`.** **STOP → suppress + cancel.**

### 7.4 Referral lifecycle (`src/lib/vouchers/referral.ts`, `domain/voucher.ts`)

```mermaid
stateDiagram-v2
    [*] --> joined : registerReferral (friend NEW, self-referral blocked,<br/>anti-abuse, flagged -> pending_admin_approval)
    joined --> rewarded : friend's welcome_gift REDEEMED BY STAFF (hard rule 9)<br/>+ cap 5/90d + not flagged-rejected + (admin approved if flagged)<br/>-> issue referral_reward REF-XXXX-XXX 10% 30d + scheduled_messages
    joined --> rejected : admin reject + reason
    flaggedPending --> joined : adminApproveReferral (admin_approved=true, pending_admin_approval=false)
    flaggedPending --> rejected : admin reject
    rewarded --> [*]
    rejected --> [*]
    note left of joined
        'flaggedPending' = status 'joined' + flags.pending_admin_approval=true
        self-referral (same phone/email) BLOCKED, existing customer BLOCKED,
        device/IP clustering -> flagged, admin queue /admin/referrals
    end note
```

### 7.5 Background-job-queue lifecycle (`src/lib/queue.ts`, `0004_job_queue.sql`)

```mermaid
stateDiagram-v2
    [*] --> queued : enqueue (unique idempotency_key, 23505 -> ok, run_at, max_attempts=5)
    queued --> processing : claim_jobs() atomic FOR UPDATE SKIP LOCKED,<br/>locked_at/by, attempts+1
    processing --> done : handler ok
    processing --> queued : error -> retry, run_at += exponential backoff<br/>(2^(n-1)*5s, cap 300s), last_error, unlock
    processing --> dead : attempts >= max_attempts OR no_handler (fatal), last_error
    done --> [*]
    dead --> [*]
```

---

## 8. Background jobs & scheduling

Two **independent** mechanisms.

### 8.1 Cron jobs (`src/jobs/*`; `src/app/api/jobs/[name]`; `docker/jobs-loop.sh`; `0003_jobs.sql`)

```mermaid
flowchart LR
    subgraph TRIGGERS["How triggered (idempotent, Bearer JOB_SECRET)"]
        CLI["npm run jobs <name>"]
        HTTP["POST /api/jobs/<name>"]
        PGCRON["pg_cron + pg_net (SQL, commented in 0003)"]
        LOOP["docker jobs-loop.sh (60s loop, compose 'jobs' / ENABLE_JOBS_SCHEDULER)"]
    end
    subgraph JOBS["Jobs (src/jobs + src/app/api/jobs/[name] JOBS map)"]
        J1["dispatch-messages<br/>every 1 min"]
        J2["order-escalation<br/>every 1 min"]
        J3["expire-vouchers<br/>hourly"]
        J4["activate-scheduled<br/>daily"]
        J5["daily-birthday<br/>daily 09:00 restaurant tz"]
        J6["data-retention-cleanup<br/>daily"]
        J7["queue (CLI + npm run jobs queue)<br/>generic job_queue worker"]
    end
    CLI --> JOBS
    HTTP --> JOBS
    PGCRON --> HTTP
    LOOP --> HTTP
```

| Job | Schedule | Effect (all idempotent) | Source |
|---|---|---|---|
| `dispatch-messages` | **1 min** | §9 pipeline; `dispatchDueMessages(limit 100)`; `message_log`; guards; SMS fallback | `src/jobs/dispatchMessages.ts` |
| `order-escalation` | **1 min** | unacknowledged `new` + `submitted_at` older than `order_ack_timeout_seconds` (90 s) + `!needs_attention` → `needs_attention=true`; **resend same** + **alert 2nd number**; `order_escalated`; no PII | `src/jobs/orderEscalation.ts` |
| `expire-vouchers` | **hourly** | `scheduled|active` → `expired` where `expires_at < now`; `audit_log voucher.expire` | `src/jobs/expireVouchers.ts` |
| `activate-scheduled` | **daily** | `scheduled` → `active` where `valid_from ≤ now < expires_at` | `src/jobs/expireVouchers.ts` |
| `daily-birthday` | **daily 09:00 restaurant time** (`RESTAURANT_TIMEZONE`/`restaurants.timezone`) | eligibility; once/year; `birthday` voucher 20% food (+`max_discount`, 7d, `applies_to:food`, `source_ref birthday:YYYY`); `birthday_offer` if marketing consent; audit; `formatMoney`; Feb-29 clamp; `birthday_lead_days`=7 | `src/jobs/dailyBirthday.ts` |
| `data-retention-cleanup` | **daily** | `anonymizeCustomer` for `last_activity_at` older than `data_retention_months_after_last_activity` (24 mo); revoke consents; delete chat; suppress scheduled; purge `events` >24 mo; `anonymizeCustomer` shared with `/api/privacy/delete` + admin | `src/jobs/dataRetentionCleanup.ts` |

**`npm run jobs queue`** (+ `POST /api/jobs/...`? no — **`queue` CLI only** + `drainLocal`) processes `job_queue`. **CLI runner** `src/jobs/run-job.ts` (`tsx`; `JOBS`; `npm run jobs <name>`; `npm run jobs` with no arg prints usage; `now` injectable). **pg_cron SQL fallbacks** in `0003_jobs.sql` (`update vouchers ... expired` / `active`). **Scheduler shell** `docker/jobs-loop.sh` maps schedules (`tick`, `last_daily_utc`, `last_birthday_local`, `RESTAURANT_TIMEZONE`, `JOBS_TARGET_URL`, `JOB_SECRET`, waits `/api/health`, `curl -fsS -X POST`, `sleep 60`, continues on failure). `src/jobs/genQr.ts` (`npm run qr`) is a **manual** QR utility, **not** cron.

### 8.2 Generic job queue (`src/lib/queue.ts`, `src/lib/jobs/*`, `0004_job_queue.sql`)

```mermaid
flowchart TB
    PRODUCER["producers in request handlers<br/>(e.g. issueWelcomeGift email, photo-resize, dispatch-message)"]
    Q[("job_queue table<br/>queued · run_at · attempts · max_attempts ·<br/>idempotency_key · locked_* · last_error · service_role only")]
    CLAIM["claim_jobs(p_type,p_limit,p_worker)<br/>FOR UPDATE SKIP LOCKED · multi-worker safe"]
    WORKER["worker: npm run jobs queue / POST /api/jobs + drainLocal<br/>registered handlers"]
    H1["email -> emailProvider().send, retry"]
    H2["photo-resize -> sharp widths 400/800/1200 jpeg q80"]
    H3["dispatch-message -> fast-track (scheduled_messages own dispatcher)"]
    DONE["done"]
    RETRY["retry + backoff"]
    DEAD["dead (dead-letter)"]
    PRODUCER -->|enqueue| Q
    Q --> CLAIM --> WORKER
    WORKER --> H1 & H2 & H3
    WORKER --> DONE & RETRY & DEAD
    RETRY --> Q
```

**Safe locally:** `drainLocal()` processes a few jobs in-process (never blocks caller; **SKIP LOCKED + idempotency** safe alongside a real worker); production runs a **separate worker**. **Email** (e.g. gift code `gift_email:voucherId`) is enqueued; `docs/SCALING.md`.

---

## 9. Retention / messaging pipeline

```mermaid
flowchart TB
    subgraph PRODUCE["Producers (insert scheduled_messages, unique idempotency_key)"]
        P1["gift issued -> gift_reminder_1 D+5 + gift_reminder_2 D+12<br/>(marketing iff marketing consent, cancel if redeemed/expired/void)"]
        P2["welcome gift redeemed -> referral_invite +2h + referral_reward<br/>(marketing, hard rule 9)"]
        P3["order submitted -> feedback_request +45m<br/>(marketing, skip if already given)"]
        P4["daily-birthday -> birthday_offer 09:00<br/>(marketing iff consent, once/year)"]
        P5["referral reward -> referral_reward<br/>(marketing)"]
        P6["optional winback (disabled by default, 30-45d)"]
        P7["separately transactional: otp_verify, gift_code_delivery,<br/>staff_new_order, manager_low_rating (no marketing guards, no PII)"]
    end
    Q[("scheduled_messages<br/>scheduled · scheduled_for · category")]
    JOB["dispatch-messages every 1 min"]
    GUARD{"evaluateSendGuards<br/>(send-time)"}
    OUT1["WhatsApp template en/ar/fr"]
    OUT2["SMS fallback"]
    LOG[("message_log")]
    PRODUCE --> Q --> JOB --> GUARD
    GUARD -->|send| OUT1 & OUT2
    GUARD -->|reschedule 09:00| Q
    GUARD -->|suppress| SUP["suppressed"]
    GUARD -->|hold| HELD["held + alert"]
    OUT1 & OUT2 --> LOG
    LOG -.->|"webhook delivered/read/failed"| WH["/api/webhooks/whatsapp"]
    WH --> LOG
```

**Categories:** `authentication | utility | marketing`. **Transactional** skips consent/quiet/cap; **not suppression**. **Marketing guards (ALL, at send time):** active per-channel marketing consent; **quiet hours 09–21 restaurant tz**; **freq cap 4/30d**; **monthly budget**; locale; **not suppressed**; `not_on_whatsapp → SMS fallback` (`SMS_FALLBACK_ENABLED`; marketing SMS needs SMS consent); **idempotency**; `message_log`. **STOP** multilingual → revoke + suppress + cancel + one confirmation. **Templates** `docs/WHATSAPP_TEMPLATES.md`. `manager_low_rating` for 1–2 star. **No PII** in staff messages; marketing includes a **Stop offers** quick-reply.

---

## 10. Security & privacy architecture

```mermaid
flowchart TB
    subgraph CLIENT["Browser (untrusted)"]
        NOPUB["NO secrets, NEXT_PUBLIC_* non-secret only,<br/>no service_role, no API keys, no OTP storage, no PII logs"]
    end
    subgraph SERVER["Next.js server (trusted)"]
        ZOD["zod validation (input + env + config)"]
        RATE["rate limiting (Upstash/mem, 429, per phone+IP+session)"]
        TOK["HMAC-SHA256 signed tokens + timingSafeEqual<br/>table · wallet(exp) · verified-phone(exp 10m) · staff(12h) · JOB_SECRET"]
        SCOPE["restaurant scoping, requireStaff staff|admin, no cross-tenant"]
        PRICE["server-side re-pricing, never trust client/AI, signed identity"]
        SECRETS["secrets server-only, .env* gitignored, production fail-loud"]
        LOG["structured JSON logs, PII strip, correlation id, no OTP/secrets"]
    end
    subgraph DB["Postgres (least privilege)"]
        RLS["RLS every table, deny-all, no anon on PII, service_role server-only bypass,<br/>approved translations, public menu read, staff/admin policies, GoTrue"]
        ENC["hashed OTP (sha256 salt+pepper), sha256 pin, hashed IP, no full birthdate, UTC"]
    end
    subgraph PRIV["Privacy / retention"]
        CONS["service vs marketing, per-channel, granted/revoked, source, policy_version,<br/>STOP, opt-out, suppressed, revocation history"]
        PII["no PII in logs/analytics/staff msgs, events no PII, audit no secrets,<br/>no customer PII to staff WhatsApp (hard rule 4)"]
        DSR["/api/privacy/export, /api/privacy/delete anonymize, admin, data-retention-cleanup 24mo,<br/>chat purge, event purge, 'Deleted customer'"]
    end
    subgraph AI["AI hardening"]
        AISEC["server-side key, untrusted input+menu, no system-prompt reveal,<br/>tool allowlist, NO price/voucher mutation (hard rules 3,6), no PII,<br/>session caps, rate limit, explicit confirmation, fallback"]
    end
    subgraph WA["WhatsApp security"]
        WASEC["X-Hub-Signature-256 raw body, verify token, provider tokens in env,<br/>HTTPS, webhook + job + inbound idempotency, no PII in templates,<br/>STOP, template approval en/ar/fr (native review)"]
    end
    CLIENT --> SERVER --> DB
    SERVER --> PRIV
    SERVER --> AISEC
    SERVER --> WASEC
```

**Platform hardening (`next.config.mjs`):** `X-Content-Type-Options:nosniff`, `X-Frame-Options:DENY`, `Referrer-Policy`, `Permissions-Policy`, `CSP`, `frame-ancestors 'none'`, `poweredByHeader:false`, HTTPS-only in prod, `next/image`. **`docs/SECURITY_REVIEW.md`, `docs/COMPLIANCE_CHECKLIST.md`.** **No unapproved machine translations (hard rule 8).** **No full birthdate (hard rule 10).** **Allergen: never state safety as fact; confirm with staff (hard rule 7).** **Google reviews: never gated/rewarded/prefilled (hard rule 1).**

---

## 11. How it runs (operator guide)

### 11.1 Local (mocks; nothing real needed)

```bash
cp .env.example .env.local
npm install
# Supabase local (Docker):  supabase start && supabase db reset     # 0001→0004 + seed
# OR cloud:  SUPABASE_URL + SUPABASE_ANON_KEY + SUPABASE_SERVICE_ROLE_KEY
npm run dev                       # http://localhost:3000   (WHATSAPP/AI/EMAIL/SMS = mock by default)
```

`npm run typecheck && npm run lint && npm test`; `npm run test:e2e` (seeded Supabase); `npm run build && npm start`.

### 11.2 npm scripts (`package.json`)

| Command | Runs |
|---|---|
| `npm run dev` | `next dev` |
| `npm run build` | `next build` |
| `npm start` | `next start` |
| `npm run lint` | `next lint` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | `vitest run` |
| `npm run test:watch` | `vitest` |
| `npm run test:e2e` | `playwright test` |
| `npm run test:all` | `lint + typecheck + test + test:e2e` |
| `npm run jobs <name>` | `tsx src/jobs/run-job.ts <name>` — `queue` · `dispatch-messages` · `order-escalation` · `expire-vouchers` · `activate-scheduled` · `daily-birthday` · `data-retention-cleanup` |
| `npm run qr [n] [out]` | `tsx src/jobs/genQr.ts` — signed table QR PNG |

### 11.3 Jobs runtime (three equivalent ways + pg_cron)

```bash
# 1) CLI (single shot; separate worker in prod)
npm run jobs dispatch-messages
npm run jobs order-escalation
npm run jobs expire-vouchers
npm run jobs activate-scheduled
npm run jobs daily-birthday
npm run jobs data-retention-cleanup
npm run jobs queue

# 2) HTTP (scheduler-friendly; idempotent; Bearer JOB_SECRET)
curl -fsS -X POST "$APP_URL/api/jobs/dispatch-messages" -H "Authorization: Bearer $JOB_SECRET"

# 3) pg_cron + pg_net inside Postgres (see supabase/migrations/0003_jobs.sql; commented)
#    cron.schedule('dispatch-messages','* * * * *', net.http_post(url..., Bearer JOB_SECRET))
#    SQL-only voucher fallbacks: update vouchers ... expired / active

# 4) Docker Compose 'jobs' service OR ENABLE_JOBS_SCHEDULER=true (docker jobs-loop.sh)
```

**Schedules** (§8.1) `dispatch-messages`/`order-escalation` **1m**; `expire-vouchers` **hourly**; `activate-scheduled` **daily**; `daily-birthday` **09:00 local**; `data-retention-cleanup` **daily**. `JOB_SECRET`. `RESTAURANT_TIMEZONE`. `JOBS_TARGET_URL`. **jobs-loop** waits `/api/health`. **`docs/DEPLOYMENT.md`.**

### 11.4 Docker

```bash
# All-in-one stack (Supabase + app + jobs scheduler)
docker compose up --build
# app :3000 (/api/health) · gateway :54321 (/rest/v1 /auth/v1) · db :54322
# migrations 0001+0002+seed applied on first boot (+ apply 0003/0004 with supabase CLI for full set)

# Self-contained image
docker build -t tablegift .
docker run -p 3000:3000 \
  -e SUPABASE_URL=... -e SUPABASE_ANON_KEY=... -e SUPABASE_SERVICE_ROLE_KEY=... \
  -e TABLE_TOKEN_SECRET=... -e WALLET_LINK_SECRET=... -e OTP_PEPPER=... -e IP_HASH_SALT=... -e SESSION_SECRET=... -e JOB_SECRET=... \
  tablegift                                   # arg 'web' (default)

# run both web + scheduler in one container:
docker run ... -e ENABLE_JOBS_SCHEDULER=true tablegift
# or:  docker run ... tablegift all
# jobs only:  docker run ... tablegift jobs
```

**Demo data** (seed): `casa`, 6 tables, ~15 items en/ar/fr, `Staff`/`1234`, `Admin`/`admin1234` (**change**). `TABLE_TOKEN_SECRET`. QR scan `/r/casa/t/<token>`; `/api/admin/tables` `PUT`; `/api/admin/qr-pdf`; `npm run qr`. **`docs/DEPLOYMENT.md`, `docs/PILOT_CHECKLIST.md`.**

### 11.5 Database migrations (apply in order; Supabase CLI or psql)

```
supabase/migrations/0001_init.sql      schema (23 tables) + next_order_number + set_updated_at + pgcrypto/pg_cron
supabase/migrations/0002_rls.sql       RLS everywhere + staff/admin policies + approved public reads
supabase/migrations/0003_jobs.sql      pg_cron schedules (commented) + SQL fallbacks + JOB_SECRET
supabase/migrations/0004_job_queue.sql job_queue + claim_jobs (SKIP LOCKED) + RLS
supabase/seed.sql                      demo restaurant + tables + staff + menu (en/ar/fr approved)
```
`supabase db reset` (local) · `supabase db push` + `supabase db seed` (cloud) · Docker auto-applies · `docs/MIGRATION_PLAN.md`. **Backups/PITR/pg_dump + restore test.**

### 11.6 CI (`.github/workflows/ci.yml`, Bash/YAML)

`verify`: Node 22 → `npm ci` → `lint` → `typecheck` → `test` → `build` (mock providers; `NEXT_PUBLIC_APP_URL`). `e2e`: `needs verify`; `supabase/postgres` service; Playwright chromium; **scaffolded** `supabase start && supabase db reset && npm run test:e2e`. `npm run test:all`. **No real providers in CI.**

### 11.7 Health, observability, PII-safety

- **`GET /api/health`** → `{ok:true,service:"tablegift"}`; `force-dynamic`; Docker `HEALTHCHECK`; jobs-loop readiness.
- **Structured JSON logs** `ts/level/msg` + safe fields; **no PII/OTP/secrets**; `correlationId`. `logger`.
- **`events`** (no-PII whitelisted; admin funnel), **`audit_log`**, **`message_log`**, **`order_notifications`**, **`scheduled_messages`**, **`job_queue.last_error`**; `monthly_budget_exceeded`; `docs/SCALING.md`. `docs/SECURITY_REVIEW.md`.
- **PostHog optional** no-PII; `POSTHOG_KEY`. **No-PII analytics `EVENT_NAMES`.**

---

## 12. Provider matrix (mock → real)

| Concern | Env switch | Mock (default) | Real | Where |
|---|---|---|---|---|
| **WhatsApp** | `WHATSAPP_PROVIDER=mock\|cloud` + `WHATSAPP_PHONE_NUMBER_ID` + `WHATSAPP_ACCESS_TOKEN` | `MockWhatsAppProvider` outbox; `failNext`; `notOnWhatsApp` | `CloudWhatsAppProvider` Meta Graph `v21.0 /messages`; templates en/ar/fr; auth copy-code; quick-reply; `not_on_whatsapp 131026/131047` | `providers/whatsapp.ts`, `index.ts`; webhook `/api/webhooks/whatsapp`; `WHATSAPP_WEBHOOK_VERIFY_TOKEN` + `WHATSAPP_APP_SECRET`; `docs/WHATSAPP_TEMPLATES.md` |
| **SMS** | `SMS_PROVIDER=mock\|http` + `SMS_API_KEY` + `SMS_ENDPOINT` | `MockSmsProvider` outbox | `HttpSmsProvider` generic POST `{to,body}` `Bearer` | `providers/sms.ts`; `SMS_FALLBACK_ENABLED`; `STAFF_WHATSAPP_NUMBERS` SMS fallback; `docs/DEPLOYMENT.md` |
| **Email** | `EMAIL_PROVIDER=mock\|resend` + `RESEND_API_KEY` + `EMAIL_FROM` | `MockEmailProvider` outbox | `ResendEmailProvider` `https://api.resend.com/emails` | `providers/email.ts`; `job_queue` `email` handler; `enqueueEmail`/`drainLocal` |
| **AI** | `AI_PROVIDER=mock\|anthropic` + `ANTHROPIC_API_KEY` + `AI_MODEL` | `MockAiProvider` deterministic; classic menu always works | `AnthropicAiProvider` `@anthropic-ai/sdk`; `messages.create`; prompt cache `ephemeral`; tools; route emits SSE output; not provider .stream | `providers/ai.ts`; `src/lib/ai/chat.ts`; `/api/chat`; `/api/admin/translate`; `ai_model` `claude-haiku-4-5-20251001` |
| **Rate limit** | `UPSTASH_REDIS_REST_URL/TOKEN` | `InMemoryRateLimiter` per-process | `UpstashRateLimiter` fixed-window `INCR`+`PEXPIRE`; fail-open | `providers/ratelimit.ts`; `hashIp` |
| **Cache** | `UPSTASH_REDIS_REST_URL/TOKEN` | `InMemoryCache` | `UpstashCache` `SET EX`/`GET`/`DEL`; read-through; no PII | `cache.ts`; restaurant 30 s |
| **Analytics** | `POSTHOG_KEY` + `POSTHOG_HOST` | `NoopAnalytics` | `PosthogAnalytics` `/capture/`; no PII | `providers/analytics.ts`; `events` table |
| **DB auth** | `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | local Supabase demo keys | Supabase cloud / self-hosted GoTrue | `db/supabase.ts`; `staff` PIN **or** `staff_users.auth_user_id`; RLS |
| **Read replica** | `SUPABASE_READ_REPLICA_URL` | primary fallback | `readReplicaClient` reads | `docs/SCALING.md` |
| **Images** | — | Next `next/image` + `sharp` `photo-resize` | CDN / Supabase Storage | `next.config`; `handlers.ts`; `docs/SCALING.md` |
| **QR** | — | `qrcode` local (PNG/dataURL/PDF) | `pdfkit` printable; table QR `TABLE_TOKEN_SECRET` | `QrCode.tsx`, `genQr.ts`, `/api/admin/qr-pdf`, `/api/admin/tables` |

**Rule:** real providers are **opt-in via env**; **no secrets in client**; **everything works locally with mocks**; `docs/COMPLIANCE_CHECKLIST.md`; **verify current official vendor docs before production.**

---

## 13. Scaling notes

- **Stateless app** + **Postgres truth** + **shared Redis** + **separate workers** + **idempotency** = safe horizontal scaling; `restaurant_id` everywhere; no sticky sessions. **`docs/SCALING.md`.**
- **One-server → separate DB → LB + N instances → +Redis → +job workers → +read replica → +shard (`restaurant_id`) → +CDN.** Per-process cache/rate-limit are **single-instance fallbacks**; set `UPSTASH_*` for multi-instance. **In-memory order numbers NOT used — DB `next_order_number()`.**
- **`readReplicaClient`** reads; primary writes; read-your-writes primary. **CDN** + `photo-resize` + object storage. **`docs/SCALING.md`.**
- **Reliability:** atomic claim `SKIP LOCKED`; idempotency keys; optimistic concurrency; retry + backoff; dead-letter; `429`; `docs/SCALING.md`. **Backups/PITR.** **`docs/PILOT_CHECKLIST.md`.**

---

## Visual legend (applied to diagrams)

| Symbol | Meaning |
|---|---|
| `[( … )]` cylinder | **Database / store** (Postgres, Redis, volumes) |
| `[[ … ]]` subroutine | **Service / module** |
| `[/ … /]` / `[\ … \]` parallelogram | **Input / output** (webhook, email, SMS, files) |
| `{ … }` rhombus | **Decision / guard** (`evaluateSendGuards`, `checkRedeemable`, `evaluateEscalation`, `isForbiddenTool`) |
| `-->` solid | **Call / write / trigger** |
| `-.->` dotted | **Async / webhook / optional / fallback / event** |
| `<b>…</b>` | **hard rule / critical** |
| `terminal` state | no outgoing transitions |
| `unique` / `UK` / `PK` / `FK` | constraints in ER |

---

*End of `BACKEND_DESIGN.md`. For the complete file inventory and all rules see **`PROJECT_OVERVIEW.md`**. No code was modified.*
