# Backend scaling & reliability

These are **stages/options**, not all-at-once. The app is **stateless**, DB-authoritative, idempotent, and observable so you can move up safely. Nothing here changes the application language (TypeScript) or the schema semantics.

## Topology baseline

### One server
Run **code + database + files on one machine** (simplest). `npm run dev` / `npm start`, local Postgres/Supabase, local file storage. Fine for a single restaurant + pilot. **But** no redundancy; secrets on one box; disk shared. (Default `docker compose` style; see local Supabase.)

### Separate database
Give the **database its own machine**. App talks over network. **Already our design:** Supabase Postgres is separate from the Next.js app; `SUPABASE_URL` + service-role. Benefits: scale app vs DB independently; backups/PITR on DB; app servers stateless. DB connection string is the only coupling. Secure the DB network; `service_role` only on app.

## Horizontal scaling + load balancer
Run **N copies of the app** behind a **load balancer** that spreads requests.
- **Stateless app:** no in-memory session/state required for correctness. Sessions/cart/OTP/vouchers/consent are in Postgres; rate-limit + cache + queue in **shared** Upstash Redis, not per-process. `InMemoryCache`/`InMemoryRateLimiter` are per-process fallbacks for **one** instance only; set `UPSTASH_REDIS_*` for multi-instance. (Order numbers use a DB sequence; OTP/jobs idempotent.)
- **Jobs** run in **separate worker** process(es), not in the web tier (see Queue). `npm run jobs <name>` / `POST /api/jobs/*`.
- Add instances without code change. Sticky sessions **not** required. TLS at LB; `X-Forwarded-For` honored (and IP-hashed, never stored raw).
- One-server → separate-DB → +LB → +N instances → +replicas/shards is a safe ladder.

## Cache (<1 ms)
`src/lib/cache.ts` `Cache` + `cached(key, ttl, loader)`.
- **In-memory** per process (`InMemoryCache`) for one server; **shared Redis** (`UpstashCache`, reuses `UPSTASH_REDIS_REST_*`) for multi-instance + <1ms. Read-through; cache down → fall through to DB.
- **Cache is never source of truth.** Currently caches **restaurant/settings** + structure; menu/pricing always recomputed from DB for **money**. **No PII / no OTP / no voucher truth in cache keys/values.** TTL short; `invalidate(key)` on writes (e.g. admin settings/menu edits).
- Rate limiting also uses the same Redis. (`src/lib/providers/ratelimit`.)

## Queue + background worker
`src/lib/queue.ts` `enqueue` + `processJobQueue` + handlers `src/lib/jobs/handlers.ts`.
- **Slow jobs go to a worker:** `email`, `photo-resize`, message dispatch, retention. We already had `scheduled_messages` (customer messaging per-minute); `job_queue` (migration `0004`) is a generic queue. 
- **Email** (e.g. gift code) is **enqueued** (`enqueueEmail`) + drained locally for dev; production runs a **separate worker** (`npm run jobs queue` / cron `POST /api/jobs/...`). 
- **Photo resizing:** `sharp`, `photo-resize` job (multiple widths); original + variants; serve via **CDN**. (`sharp` installed.)
- **Atomic claim** `claim_jobs()` `FOR UPDATE SKIP LOCKED`; **multi-worker safe**. **Idempotency key**; **retry + exponential backoff**; **dead-letter** (`status=dead`); no PII in logs. 
- Keep web tier responsive; scale workers independently.

## CDN (images + assets)
- **Next.js image optimization** (`next/image`, remote patterns) + `loading=lazy` + `sizes`; **menu `<Image>`.**
- **Images served from a CDN** (e.g. Vercel Image Optimization, Cloudflare Images/R2, Supabase Storage + CDN): **copies in hundreds of cities, served from nearest.** `photo-resize` produces variants; store in object storage; `photo_url` points at CDN URL. Static assets + `_next/static` cached. 
- CDN cache headers; immutable hashed assets. Never put PII in public CDN paths.

## Replicas + Shards
- **Replicas (read copies):** `readReplicaClient()` (`SUPABASE_READ_REPLICA_URL`); **primary for writes, replica for reads** (menu, analytics, reporting, admin). Read-your-writes uses primary. `docs/DEPLOYMENT`. Supabase read replicas. 
- **Shards:** split data itself (e.g. by `restaurant_id`, which is on **every table**, or by customer). Single restaurant today; `restaurant_id` everywhere means **shard key ready**; cross-shard transactions avoided. Application-level sharding or DB sharding (Citus) without changing app queries keyed by `restaurant_id`. 
- Replicas **+** shards together: copies take reads, then data split.

## Rate limiting
`src/lib/providers/ratelimit.ts` `RateLimiter`.
- **Upstash Redis** fixed-window (multi-instance) + in-memory fallback. **Per phone + IP + session** (OTP, claim, referral), per session + IP (`/api/chat`), per session (orders), staff-login, job. Hashed IPs (`ip_hash`, never raw). `429`. Fail-open for availability where safe. (already; retained.)

## Indexing
`supabase/migrations/0001_init.sql`. 
- `customers(phone_e164)`, `email`, **lower(email)**; `vouchers(code)`, `(customer_id)`, `(status, expires_at)`, `(restaurant_id, bill_ref) where redeemed`, one-active-welcome partial unique, birthday-year unique; `scheduled_messages(status, scheduled_for)`, `idempotency_key` unique; `orders(restaurant_id,status,submitted_at)`, `(restaurant_id,number)`; `order_notifications(provider_message_id)`; `message_log(customer,category,created_at)`, `(restaurant,category,created_at)`, `provider_message_id`; `events(name,created_at)`,`(restaurant,name,created_at)`; `consents`, `audit_log`, `job_queue(status,run_at)`, `idempotency`, `claim_jobs`. 
- Partial + unique + expression indexes. PKs. FKs. `ANALYZE` in ops. Keep money in ints. 

## Idempotency
- `orders.idempotency_key` (+ `session,key` unique) **duplicate-order guard**; server re-price. 
- `scheduled_messages.idempotency_key` unique; `job_queue.idempotency_key` unique + SKIP LOCKED; `message_log.idempotency_key`. 
- **Webhook idempotency:** WhatsApp inbound `provider_message_id` dedup; status updates; order ack idempotent; staff redeem optimistic concurrency + `already_redeemed`; voucher status checks. 
- **Jobs idempotent + safe to retry.** `next_order_number()` atomic. 

## Observability
- `src/lib/logging.ts` **structured JSON, no PII, no OTP, no secrets**, correlation id (`x-correlation-id`). 
- `message_log` (provider id, template, category, status sent/delivered/read/failed, error, cost, timestamps; webhook-updated); `scheduled_messages`; `order_notifications`. 
- `events` (**no PII**, whitelisted names); `audit_log` (create/redeem/void/edit/settings/order/referral; no secrets); admin message center + analytics; `job_queue.last_error`; budget alerts (`monthly_budget_exceeded`); `docs/SECURITY_REVIEW`. 
- Metrics suggested: request latency, error rate, queue depth/lag, cache hit, DB pool, job retry/dead, message delivery/read, escalation. 

## Migration note
Apply `0004_job_queue.sql`. Worker registers handlers. Cache invalidation on admin writes. Real CDN + read replica + multi-instance need env + infra, not code changes.

## What is code vs. deployment
- **Code (this repo):** stateless app; shared cache; queue + worker + handlers + idempotency + retry; rate limit; indexes; read-replica client; `next/image` + photo-resize; logging; events + audit + message logs.
- **Deployment (you provision):** LB; N app instances; separate DB machine; Upstash; worker process; read replicas; sharding; CDN; object storage; backups. **One-server** works with none of those extras.
