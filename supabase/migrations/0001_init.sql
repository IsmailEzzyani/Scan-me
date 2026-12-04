-- TableGift schema. Single restaurant; restaurant_id on every table. (spec section 14)
-- UTC timestamps. Birthday day + month only (no year). OTP hashed.

create extension if not exists pgcrypto;
create extension if not exists pg_cron;  -- scheduling; see 0003_jobs.sql + README

-- ---------- updated_at trigger ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end; $$;

-- ---------- restaurants ----------
create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid, -- self-ref for uniformity; always equals id
  name text not null,
  slug text not null unique,
  branding jsonb not null default '{}'::jsonb,
  timezone text not null default 'UTC',
  currency text not null default 'USD',
  default_locale text not null default 'en',
  google_place_id text,
  config jsonb not null default '{}'::jsonb, -- section 2 defaults merged app-side
  privacy_policy jsonb not null default '{}'::jsonb, -- {en,ar,fr}
  terms jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- tables ----------
create table public.tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  number text not null,
  token_version int not null default 1,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, number)
);

-- ---------- menu ----------
create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.menu_category_translations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  menu_category_id uuid not null references public.menu_categories(id) on delete cascade,
  locale text not null check (locale in ('en','ar','fr')),
  name text,
  status text not null default 'draft' check (status in ('draft','approved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (menu_category_id, locale)
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  category_id uuid not null references public.menu_categories(id) on delete restrict,
  name text not null,
  description text,
  price int not null check (price >= 0), -- minor units
  photo_url text,
  allergens text[] not null default '{}',
  tags text[] not null default '{}',
  available boolean not null default true,
  sort_order int not null default 0,
  kind text not null default 'food', -- food|drink|main
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.menu_item_translations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  locale text not null check (locale in ('en','ar','fr')),
  name text,
  description text,
  status text not null default 'draft' check (status in ('draft','approved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (menu_item_id, locale)
);

-- ---------- customers ----------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text,
  phone_e164 text,           -- unique per restaurant
  email text,                -- unique per restaurant (lowercased)
  birthday_day int check (birthday_day between 1 and 31),   -- day + month ONLY (hard rule 10)
  birthday_month int check (birthday_month between 1 and 12),
  locale text not null default 'en' check (locale in ('en','ar','fr')),
  phone_verified_at timestamptz,
  referral_code text unique,
  referred_by uuid references public.customers(id) on delete set null,
  suppressed boolean not null default false,
  number_on_whatsapp boolean not null default true,
  last_activity_at timestamptz not null default now(),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- normalized uniqueness among non-deleted
  constraint customers_phone_unique unique (restaurant_id, phone_e164),
  constraint customers_email_unique unique (restaurant_id, email)
);
-- case-insensitive email uniqueness
create unique index customers_email_lower_idx on public.customers (restaurant_id, lower(email)) where email is not null and deleted_at is null;

-- ---------- consents ----------
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  purpose text not null check (purpose in ('service','marketing')),
  channel text not null check (channel in ('whatsapp','sms','email')),
  granted_at timestamptz,
  revoked_at timestamptz, -- revocation history kept; rows not deleted
  source text not null default 'form',
  policy_version text not null default '1.0',
  ip_hash text,           -- hashed, never raw IP
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- OTP (hashed; never logged) ----------
create table public.otp_requests (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  phone_e164 text not null,
  code_hash text not null,   -- sha256(salt:code:pepper); never plaintext
  salt text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  max_attempts int not null default 3,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------- staff (referenced by vouchers) ----------
create table public.staff_users (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  role text not null default 'staff' check (role in ('staff','admin')),
  name text not null,
  pin_hash text,        -- sha256(salt:pin); no plaintext
  pin_salt text,
  auth_user_id uuid,    -- Supabase Auth user id
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- vouchers ----------
create table public.vouchers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  type text not null check (type in ('welcome_gift','birthday','referral_reward','winback')),
  benefit_type text not null check (benefit_type in ('free_item','percent','fixed')),
  benefit_value int not null default 0, -- percent or minor units; 0 for free_item
  item_ref text,                         -- item id or category id for free_item
  code text not null unique,             -- unambiguous alphabet, prefix by type
  status text not null default 'scheduled' check (status in ('scheduled','active','redeemed','expired','void')),
  valid_from timestamptz not null,
  expires_at timestamptz not null,
  rules jsonb not null default '{}'::jsonb, -- min_spend,max_discount,requires_main_course,applies_to
  source_ref text,
  redeemed_at timestamptz,
  redeemed_by uuid references public.staff_users(id) on delete set null,
  bill_ref text,
  bill_total int, -- minor units for ROI
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vouchers_customer_idx on public.vouchers(customer_id);
create index vouchers_code_idx on public.vouchers(code);
create index vouchers_status_expiry_idx on public.vouchers(status, expires_at);
create index vouchers_billref_idx on public.vouchers(restaurant_id, bill_ref) where status = 'redeemed';
-- one active/scheduled welcome gift per customer (also enforced app-side per phone+email)
create unique index vouchers_one_active_welcome_idx on public.vouchers(customer_id)
  where type = 'welcome_gift' and status in ('scheduled','active');
-- birthday once per calendar year per customer
create unique index vouchers_birthday_year_idx on public.vouchers(customer_id, source_ref)
  where type = 'birthday';

-- ---------- referrals ----------
create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  referrer_id uuid not null references public.customers(id) on delete cascade,
  friend_id uuid not null references public.customers(id) on delete cascade,
  status text not null default 'joined' check (status in ('joined','redeemed','rewarded','rejected')),
  reject_reason text,
  flags jsonb not null default '{}'::jsonb, -- device/IP clusters, pending_admin_approval, admin_approved
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (referrer_id, friend_id)
);

-- ---------- sessions ----------
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  locale text not null default 'en',
  device_fingerprint text, -- lite; not PII
  cart jsonb not null default '[]'::jsonb,
  ai_messages_used int not null default 0,
  ai_tokens_used int not null default 0,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- chat messages (no PII beyond what guest typed; retention applied) ----------
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  role text not null check (role in ('user','assistant','system','tool')),
  content text not null default '',
  tool_calls jsonb not null default '[]'::jsonb, -- no PII
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- orders ----------
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid not null references public.sessions(id) on delete cascade,
  table_id uuid not null references public.tables(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  number int not null,
  status text not null default 'new' check (status in ('new','acknowledged','preparing','served','cancelled')),
  subtotal int not null default 0, -- minor units, server-calculated
  notes text,
  has_allergy boolean not null default false,
  needs_attention boolean not null default false,
  submitted_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, number),
  unique (session_id, idempotency_key)
);
create index orders_status_idx on public.orders(restaurant_id, status, submitted_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  item_id uuid not null references public.menu_items(id) on delete restrict,
  name_snapshot text not null,
  unit_price_snapshot int not null, -- minor units
  quantity int not null check (quantity > 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  staff_number_ref text not null, -- number or group id; NEVER customer PII
  provider_message_id text,
  status text not null default 'pending' check (status in ('pending','sent','delivered','failed','acknowledged')),
  sent_at timestamptz,
  delivered_at timestamptz,
  acknowledged_at timestamptz,
  retries int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index order_notifications_order_idx on public.order_notifications(order_id);
create index order_notifications_pmid_idx on public.order_notifications(provider_message_id);

-- ---------- feedback ----------
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  session_id uuid references public.sessions(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  rating int not null check (rating between 1 and 5),
  tags text[] not null default '{}',
  comment text,
  private_to_manager boolean not null default true,
  google_clicked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- scheduled messages + log ----------
create table public.scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  template_key text not null,
  params jsonb not null default '{}'::jsonb,
  channel text not null default 'whatsapp' check (channel in ('whatsapp','sms','email')),
  scheduled_for timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','queued','sent','delivered','read','failed','held','suppressed')),
  idempotency_key text not null unique, -- prevents duplicates
  category text not null default 'marketing' check (category in ('authentication','utility','marketing')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index scheduled_messages_due_idx on public.scheduled_messages(status, scheduled_for);

create table public.message_log (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null, -- nullable; no PII
  provider text not null default 'mock',
  provider_message_id text,
  template_key text not null default '',
  category text not null default 'utility' check (category in ('authentication','utility','marketing')),
  status text not null default 'queued', -- sent/delivered/read/failed/...
  error text,
  cost_category text,
  idempotency_key text,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index message_log_customer_idx on public.message_log(customer_id, category, created_at);
create index message_log_pmid_idx on public.message_log(provider_message_id);
create index message_log_restaurant_idx on public.message_log(restaurant_id, category, created_at);

-- ---------- events (no PII) ----------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants(id) on delete set null,
  name text not null,
  session_id uuid,
  customer_id uuid, -- nullable; not used for PII
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index events_name_idx on public.events(name, created_at);
create index events_restaurant_idx on public.events(restaurant_id, name, created_at);

-- ---------- audit log ----------
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurants(id) on delete set null,
  actor text, -- staff id or 'system'
  action text not null,
  entity text not null,
  entity_id uuid,
  diff jsonb not null default '{}'::jsonb, -- no secrets/OTP
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log(entity, entity_id, created_at);

-- ---------- order number sequence ----------
create table public.order_counters (
  restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
  last_number int not null default 0
);

create or replace function public.next_order_number(p_restaurant_id uuid)
returns int language plpgsql as $$
declare n int;
begin
  insert into public.order_counters(restaurant_id, last_number) values (p_restaurant_id, 1)
    on conflict (restaurant_id) do update set last_number = public.order_counters.last_number + 1
    returning last_number into n;
  return n;
end; $$;

-- ---------- updated_at triggers ----------
do $$
declare t text;
begin
  foreach t in array array[
    'restaurants','tables','menu_categories','menu_category_translations','menu_items','menu_item_translations',
    'customers','consents','vouchers','referrals','sessions','chat_messages','orders','order_items',
    'order_notifications','feedback','scheduled_messages','staff_users'
  ] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;
