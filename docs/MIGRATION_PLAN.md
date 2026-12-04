# Migration plan

Ordered Supabase migrations in `supabase/migrations/`:
1. `0001_init.sql` — extensions; tables (restaurants/settings, tables, menu + translations, customers, consents, otp_requests, staff_users, vouchers, referrals, sessions, chat_messages, orders, order_items, order_notifications, feedback, scheduled_messages, message_log, events, audit_log, order_counters); constraints; indexes; `next_order_number()`; `set_updated_at()`.
2. `0002_rls.sql` — RLS on every table; staff/admin policy helpers; no anon on PII; public menu read (approved).
3. `0003_jobs.sql` — pg_cron scheduling (commented; JOB_SECRET API alternative).

Then `supabase/seed.sql` — 1 restaurant, 6 tables, ~15 items en/ar/fr, demo staff+admin (CHANGE PINs). Table QR tokens are HMAC-signed app-side (`TABLE_TOKEN_SECRET`); admin generates QR; revoke/rotate via `token_version`.
