# WhatsApp templates

Drafts in `supabase/whatsapp-templates/templates.json` (also `src/lib/messaging/templates.ts`). **Produce en/ar/fr.** One approved version per language per template. **A native Arabic + French speaker must review translations before submission.** Tone: warm, short, ≤1 emoji, one link. **Marketing templates include a "Stop offers" quick-reply.** Keep transactional free of promo content. Variables can't contain line breaks; item lists inline with separators.

`approval_status` field in admin: `draft` → `submitted` → `approved`.

| name | category | languages | variables | trigger | stop button | approval |
|---|---|---|---|---|---|---|
| otp_verify | authentication | en ar fr | {{1}}=code | phone verification; standard auth format + copy-code button | — | draft |
| gift_code_delivery | utility | en ar fr | {{1}} name {{2}} offer {{3}} code {{4}} valid_from {{5}} valid_to {{6}} wallet | after OTP; no marketing needed; no promo | — | draft |
| gift_reminder_1 | marketing | en ar fr | {{1}} name {{2}} restaurant {{3}} until {{4}} code | gift_issued → D+5; cancel if redeemed/expired | Stop offers | draft |
| gift_reminder_2 | marketing | en ar fr | {{1}} name {{2}} days_left {{3}} restaurant {{4}} code | gift_issued → D+12; cancel if redeemed/expired | Stop offers | draft |
| birthday_offer | marketing | en ar fr | {{1}} name {{2}} benefit {{3}} restaurant {{4}} from {{5}} to {{6}} code | daily 09:00 local; lead days; once/year | Stop offers | draft |
| referral_invite | marketing | en ar fr | {{1}} restaurant {{2}} name {{3}} reward {{4}} referral_url | gift_redeemed → +2h | Stop offers | draft |
| referral_reward | marketing | en ar fr | {{1}} restaurant {{2}} name {{3}} benefit {{4}} until {{5}} code | friend_redeemed → reward issued (after friend gift redeemed) | Stop offers | draft |
| feedback_request | marketing | en ar fr | {{1}} restaurant {{2}} name {{3}} url | order_submitted → +45m if not given; marketing consent | Stop offers | draft |
| winback | marketing (off by default) | en ar fr | {{1}} restaurant {{2}} name {{3}} benefit {{4}} until {{5}} code | optional; winback_after_days 30-45 | Stop offers | draft |
| staff_new_order | utility (staff) | en ar fr | {{1}} order# {{2}} table {{3}} items {{4}} notes {{5}} allergy | order submitted; to staff; **no customer PII** | — | draft |
| manager_low_rating | utility (staff) | en ar fr | {{1}} rating {{2}} table {{3}} comment | rating 1-2; optional manager alert; no customer PII | — | draft |

Sample English bodies: see spec section 9; exact strings in `templates.ts`.

Send guards applied to every marketing message at send time: active marketing consent per channel; quiet hours; frequency cap; locale; not suppressed; idempotency; monthly budget. WhatsApp first; SMS fallback if not on WhatsApp/delivery fails; every attempt logged in `message_log`.
