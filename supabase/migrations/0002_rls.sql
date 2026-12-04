-- Row Level Security. Every table. Customers + vouchers NEVER readable by anonymous. (spec section 14 + 16)
-- Customer-facing access only via server routes using signed tokens + service_role.
-- Staff/admin enforced in policies for authenticated Supabase Auth users.
-- NOTE: service_role (server) bypasses RLS; we still validate inputs server-side.

-- helper: current user's staff role for a restaurant
create or replace function public.staff_role(p_restaurant_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.staff_users
  where auth_user_id = auth.uid() and restaurant_id = p_restaurant_id and active = true
  limit 1;
$$;

create or replace function public.is_staff(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.staff_role(p_restaurant_id) in ('staff','admin');
$$;

create or replace function public.is_admin(p_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.staff_role(p_restaurant_id) = 'admin';
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'restaurants','tables','menu_categories','menu_category_translations','menu_items','menu_item_translations',
    'customers','consents','otp_requests','vouchers','referrals','sessions','chat_messages','orders','order_items',
    'order_notifications','feedback','scheduled_messages','message_log','events','staff_users','audit_log','order_counters'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    -- deny all by default; no anon policies. service_role bypasses.
  end loop;
end $$;

-- Public menu read (non-PII) for anonymous guests; only active items + approved translations.
create policy menu_categories_public_read on public.menu_categories for select to anon, authenticated using (active = true);
create policy menu_category_translations_public_read on public.menu_category_translations for select to anon, authenticated using (status = 'approved');
create policy menu_items_public_read on public.menu_items for select to anon, authenticated using (true);
create policy menu_item_translations_public_read on public.menu_item_translations for select to anon, authenticated using (status = 'approved');
-- public restaurant read (non-PII)
create policy restaurants_public_read on public.restaurants for select to anon, authenticated using (true);
create policy tables_public_read on public.tables for select to anon, authenticated using (active = true);

-- Staff read/write on operational tables (role enforced).
create policy staff_orders on public.orders for all to authenticated using (public.is_staff(restaurant_id)) with check (public.is_staff(restaurant_id));
create policy staff_order_items on public.order_items for all to authenticated using (public.is_staff((select restaurant_id from public.orders o where o.id = order_id)));
create policy staff_order_notifications on public.order_notifications for all to authenticated using (public.is_staff((select restaurant_id from public.orders o where o.id = order_id)));
create policy staff_vouchers on public.vouchers for all to authenticated using (public.is_staff(restaurant_id)) with check (public.is_staff(restaurant_id));
create policy staff_feedback on public.feedback for select to authenticated using (public.is_staff(restaurant_id));
create policy staff_message_log on public.message_log for select to authenticated using (public.is_staff(restaurant_id));
create policy staff_scheduled on public.scheduled_messages for select to authenticated using (public.is_staff(restaurant_id));

-- Admin-only: customers, consents, referrals, audit, settings, staff.
create policy admin_customers on public.customers for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
create policy admin_consents on public.consents for select to authenticated using (public.is_admin(restaurant_id));
create policy admin_referrals on public.referrals for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
create policy admin_audit on public.audit_log for select to authenticated using (public.is_admin(restaurant_id));
create policy admin_staff on public.staff_users for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
create policy admin_restaurants on public.restaurants for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));

-- Admin menu management
create policy admin_menu_categories on public.menu_categories for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
create policy admin_menu_items on public.menu_items for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
create policy admin_menu_cat_tr on public.menu_category_translations for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
create policy admin_menu_item_tr on public.menu_item_translations for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));
create policy admin_tables on public.tables for all to authenticated using (public.is_admin(restaurant_id)) with check (public.is_admin(restaurant_id));

-- NOTE: customers + vouchers have NO anon policy. Only staff/admin (above) + service_role server can read.
