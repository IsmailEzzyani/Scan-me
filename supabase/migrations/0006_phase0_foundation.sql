-- Phase 0 Foundation:
-- 0.1 Staff role model (owner|manager|waiter|host|kitchen|runner)
-- 0.2 Table sessions (one voucher per open session)
-- 0.3 Order status pipeline (received -> acknowledged -> preparing -> served -> delivered | cancelled)
-- 0.5 86 / availability (is_available + eighty_sixed_at)
-- 0.7 Alerts backbone (alert_rules + alert_events)
-- 0.8 Data-request queue (data_requests)
-- 0.9 Customer timezone + channel preference + snooze + last_order_at
-- 0.10 Birthday schema (birth_month, birth_day, birthday_opt_in) + wallet_links

-- 0.1 Staff roles
alter table public.staff_users drop constraint if exists staff_users_role_check;
update public.staff_users set role = 'owner' where role = 'admin';
update public.staff_users set role = 'waiter' where role = 'staff';
alter table public.staff_users
  alter column role set default 'waiter',
  add constraint staff_users_role_check
    check (role in ('owner','manager','waiter','host','kitchen','runner'));

create or replace function public.is_staff(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.staff_role(p_restaurant_id) in ('owner','manager','waiter','host','kitchen','runner');
$$;

create or replace function public.is_admin(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.staff_role(p_restaurant_id) in ('owner','manager');
$$;

-- 0.2 Table sessions
create table if not exists public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete cascade,
  opened_by uuid references public.staff_users(id) on delete set null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index if not exists table_sessions_one_open_idx
  on public.table_sessions(table_id) where closed_at is null;
alter table public.table_sessions enable row level security;
drop policy if exists staff_table_sessions on public.table_sessions;
create policy staff_table_sessions on public.table_sessions
  for all to authenticated
  using (public.is_staff(restaurant_id))
  with check (public.is_staff(restaurant_id));

alter table public.orders
  add column if not exists table_session_id uuid references public.table_sessions(id) on delete set null;

alter table public.vouchers
  add column if not exists session_id uuid references public.table_sessions(id) on delete set null;
create unique index if not exists vouchers_one_per_session_idx
  on public.vouchers(session_id) where status = 'redeemed' and session_id is not null;

-- 0.3 Order status pipeline
do $$ begin
  if not exists (select 1 from pg_type where typname = 'order_status') then
    create type public.order_status as enum ('received','acknowledged','preparing','served','delivered','cancelled');
  end if;
end $$;

alter table public.orders drop constraint if exists orders_status_check;
update public.orders set status = 'received' where status = 'new';
alter table public.orders
  alter column status drop default,
  alter column status type public.order_status using status::public.order_status,
  alter column status set default 'received';

alter table public.orders
  add column if not exists assigned_to uuid references public.staff_users(id) on delete set null,
  add column if not exists flagged_issue text;

-- 0.5 86 / availability + menu fields
alter table public.menu_items
  add column if not exists is_available boolean not null default true,
  add column if not exists eighty_sixed_at timestamptz,
  add column if not exists dietary_tags text[] not null default '{}',
  add column if not exists image_url text;
update public.menu_items set is_available = available where is_available is distinct from available;

-- 0.7 Alerts backbone
create table if not exists public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  kind text not null check (kind in ('escalation','low_feedback','budget_80','template_rejected','referral_pending','redemption_failure_spike')),
  threshold jsonb not null default '{}'::jsonb,
  channels text[] not null default '{in_app}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, kind)
);

create table if not exists public.alert_events (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  rule_id uuid references public.alert_rules(id) on delete set null,
  kind text not null check (kind in ('escalation','low_feedback','budget_80','template_rejected','referral_pending','redemption_failure_spike')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  acked_by uuid references public.staff_users(id) on delete set null,
  acked_at timestamptz
);
create index if not exists alert_events_unacked_idx on public.alert_events(restaurant_id, acked_at, created_at desc);

alter table public.alert_rules enable row level security;
alter table public.alert_events enable row level security;
drop policy if exists admin_alert_rules on public.alert_rules;
create policy admin_alert_rules on public.alert_rules for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
drop policy if exists staff_alert_events on public.alert_events;
create policy staff_alert_events on public.alert_events for all to authenticated using (public.is_staff(restaurant_id)) with check (public.is_staff(restaurant_id));

-- 0.8 Data-request queue (GDPR export/delete)
create table if not exists public.data_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  kind text not null check (kind in ('export','delete')),
  status text not null default 'pending' check (status in ('pending','completed','rejected')),
  notes text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.staff_users(id) on delete set null
);
alter table public.data_requests enable row level security;
drop policy if exists admin_data_requests on public.data_requests;
create policy admin_data_requests on public.data_requests for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));

-- 0.9 + 0.10 + 3.13 Customer timezone, birthday opt-in, preferences, wallet_links
alter table public.customers
  add column if not exists timezone text,
  add column if not exists channel_preference text check (channel_preference in ('whatsapp','sms')),
  add column if not exists snooze_until timestamptz,
  add column if not exists last_order_at timestamptz,
  add column if not exists birth_month smallint check (birth_month between 1 and 12),
  add column if not exists birth_day smallint check (birth_day between 1 and 31),
  add column if not exists birthday_opt_in boolean not null default false,
  add column if not exists tags text[] not null default '{}',
  add column if not exists notes text;

update public.customers
   set birth_month = coalesce(birth_month, birthday_month),
       birth_day = coalesce(birth_day, birthday_day),
       birthday_opt_in = case when birthday_day is not null and birthday_month is not null then true else birthday_opt_in end
 where birth_month is null and birthday_month is not null;

create table if not exists public.wallet_links (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.wallet_links enable row level security;

-- Staff shift notes
create table if not exists public.shift_notes (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  staff_id uuid references public.staff_users(id) on delete set null,
  staff_name text not null,
  note text not null,
  created_at timestamptz not null default now()
);
alter table public.shift_notes enable row level security;
drop policy if exists staff_shift_notes on public.shift_notes;
create policy staff_shift_notes on public.shift_notes for all to authenticated using (public.is_staff(restaurant_id)) with check (public.is_staff(restaurant_id));

-- Feedback handling fields (manager inbox)
alter table public.feedback
  add column if not exists handled_at timestamptz,
  add column if not exists handled_by uuid references public.staff_users(id) on delete set null,
  add column if not exists manager_note text,
  add column if not exists manager_reply text;
