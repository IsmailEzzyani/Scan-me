-- Seed: one restaurant, 6 tables, ~15 items en/ar/fr, demo staff + admin. (spec section 14)
-- Table QR tokens are HMAC-signed app-side with TABLE_TOKEN_SECRET; seed sets token_version=1.
-- Demo staff PINs (hash = sha256(salt:pin)): staff 'staff'/'1234', admin 'admin'/'admin1234'. CHANGE IN PRODUCTION.

insert into public.restaurants (id, name, slug, timezone, currency, default_locale, google_place_id, branding, config)
values (
  '00000000-0000-0000-0000-000000000001', 'Casa Table', 'casa', 'America/New_York', 'USD', 'en', null,
  '{"primary_color":"#c2410c","logo_url":null}'::jsonb,
  '{
    "gift_offer_name":"Free appetizer",
    "gift_validity_days":15,
    "gift_redeemable_from_delay_days":1,
    "gift_requires_main_course":false,
    "gift_reminder_days_after_issue":[5,12],
    "birthday_enabled":true,
    "birthday_benefit_percent":20,
    "birthday_max_discount_amount":0,
    "birthday_lead_days":7,
    "birthday_valid_days":7,
    "birthday_min_account_age_days":14,
    "referral_enabled":true,
    "referral_reward_percent":10,
    "referral_reward_valid_days":30,
    "referral_reward_cap":5,
    "one_voucher_per_bill":true,
    "marketing_quiet_hours":{"start":"09:00","end":"21:00"},
    "max_marketing_messages_per_customer_per_30_days":4,
    "monthly_marketing_message_budget":0,
    "feedback_message_delay_minutes":45,
    "winback_enabled":false,
    "winback_after_days":{"min":30,"max":45},
    "otp_length":6,
    "otp_expiry_minutes":5,
    "otp_max_attempts":3,
    "order_delivery":"both",
    "order_ack_timeout_seconds":90,
    "staff_whatsapp_numbers":[],
    "ai_model":"claude-haiku-4-5-20251001",
    "ai_max_messages_per_session":40,
    "ai_max_tokens_per_session":50000,
    "data_retention_months_after_last_activity":24,
    "supported_locales":["en","ar","fr"]
  }'::jsonb
) on conflict (slug) do nothing;

insert into public.tables (restaurant_id, number, token_version, active)
select '00000000-0000-0000-0000-000000000001', n::text, 1, true from generate_series(1,6) as n
on conflict do nothing;

insert into public.order_counters (restaurant_id, last_number) values ('00000000-0000-0000-0000-000000000001', 0) on conflict do nothing;

-- staff
insert into public.staff_users (restaurant_id, role, name, pin_hash, pin_salt, active) values
  ('00000000-0000-0000-0000-000000000001','waiter','Staff', encode(digest('staffsalt' || ':' || '1234','sha256'),'hex'), 'staffsalt', true),
  ('00000000-0000-0000-0000-000000000001','owner','Admin', encode(digest('adminsalt' || ':' || 'admin1234','sha256'),'hex'), 'adminsalt', true)
on conflict do nothing;

-- menu categories
insert into public.menu_categories (id, restaurant_id, name, sort_order, active) values
  ('11111111-1111-1111-1111-111111111101','00000000-0000-0000-0000-000000000001','Starters',1,true),
  ('11111111-1111-1111-1111-111111111102','00000000-0000-0000-0000-000000000001','Mains',2,true),
  ('11111111-1111-1111-1111-111111111103','00000000-0000-0000-0000-000000000001','Salads',3,true),
  ('11111111-1111-1111-1111-111111111104','00000000-0000-0000-0000-000000000001','Drinks',4,true),
  ('11111111-1111-1111-1111-111111111105','00000000-0000-0000-0000-000000000001','Desserts',5,true)
on conflict do nothing;

-- category translations (approved)
insert into public.menu_category_translations (restaurant_id, menu_category_id, locale, name, status) values
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','ar','المقبلات','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','fr','Entrées','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111102','ar','الأطباق الرئيسية','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111102','fr','Plats','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111103','ar','السلطات','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111103','fr','Salades','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111104','ar','المشروبات','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111104','fr','Boissons','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111105','ar','الحلويات','approved'),
  ('00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111105','fr','Desserts','approved')
on conflict do nothing;

-- menu items (~15). price in minor units. kind food/drink. allergens + tags.
insert into public.menu_items (id, restaurant_id, category_id, name, description, price, allergens, tags, available, sort_order, kind) values
  ('22222222-2222-2222-2222-222222222201','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','Hummus','Creamy chickpea dip with olive oil, lemon, pine nuts',690,'{sesame}','{vegetarian,vegan}',true,1,'food'),
  ('22222222-2222-2222-2222-222222222202','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','Falafel','Crispy chickpea patties, tahini, pickles',790,'{gluten,sesame}','{vegetarian,vegan}',true,2,'food'),
  ('22222222-2222-2222-2222-222222222203','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','Garlic Bread','Toasted bread, garlic butter, parsley',590,'{gluten,dairy}','{vegetarian}',true,3,'food'),
  ('22222222-2222-2222-2222-222222222204','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','Soup of the Day','Seasonal, ask your waiter',490,'{}','{}',true,4,'food'),
  ('22222222-2222-2222-2222-222222222211','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111102','Grilled Chicken','Herb-marinated chicken, seasonal vegetables',1899,'{}','{halal}',true,1,'main'),
  ('22222222-2222-2222-2222-222222222212','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111102','Beef Burger','Beef patty, lettuce, tomato, house sauce, fries',1699,'{gluten,dairy}','{}',true,2,'main'),
  ('22222222-2222-2222-2222-222222222213','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111102','Margherita Pizza','Tomato, mozzarella, basil',1499,'{gluten,dairy}','{vegetarian}',true,3,'main'),
  ('22222222-2222-2222-2222-222222222214','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111102','Vegetable Tagine','Slow-cooked vegetables, preserved lemon, almonds',1599,'{nuts}','{vegetarian,vegan,halal}',true,4,'main'),
  ('22222222-2222-2222-2222-222222222215','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111102','Grilled Fish','White fish, lemon, herbs, rice',1999,'{fish}','{}',true,5,'main'),
  ('22222222-2222-2222-2222-222222222221','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111103','Greek Salad','Tomato, cucumber, olives, feta',990,'{dairy}','{vegetarian}',true,1,'food'),
  ('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111103','Caesar Salad','Romaine, parmesan, croutons, caesar',1090,'{gluten,dairy,fish}','{vegetarian}',true,2,'food'),
  ('22222222-2222-2222-2222-222222222231','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111104','Sparkling Water','500ml',250,'{}','{vegan}',true,1,'drink'),
  ('22222222-2222-2222-2222-222222222232','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111104','Fresh Orange Juice','100% orange',490,'{}','{vegan}',true,2,'drink'),
  ('22222222-2222-2222-2222-222222222233','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111104','Mint Lemonade','Fresh mint, lemon',450,'{}','{vegan}',true,3,'drink'),
  ('22222222-2222-2222-2222-222222222241','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111105','Chocolate Cake','Dark chocolate, whipped cream',790,'{gluten,dairy,eggs,nuts}','{vegetarian}',true,1,'food'),
  ('22222222-2222-2222-2222-222222222242','00000000-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111105','Baklava','Layers of pastry, pistachio, syrup',690,'{gluten,nuts,dairy}','{vegetarian}',true,2,'food')
on conflict do nothing;

-- A few approved translations (en/ar/fr) for demo; rest fall back to English.
insert into public.menu_item_translations (restaurant_id, menu_item_id, locale, name, description, status) values
  ('00000000-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222201','ar','حمص','حمص كريمي بزيت الزيتون والليمون والصنوبر','approved'),
  ('00000000-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222201','fr','Houmous','Purée de pois chiches, huile d''olive, citron, pignons','approved'),
  ('00000000-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222211','ar','دجاج مشوي','دجاج بالأعشاب مع خضروات الموسم','approved'),
  ('00000000-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222211','fr','Poulet grillé','Poulet mariné aux herbes, légumes de saison','approved'),
  ('00000000-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222213','ar','بيتزا مارغريتا','طماطم وموتزاريلا وريحان','approved'),
  ('00000000-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222213','fr','Pizza Margherita','Tomate, mozzarella, basilic','approved')
on conflict do nothing;
