# Compliance checklist (for the owner)

This file lists what you must verify for your jurisdiction. **Not legal advice.** Have a qualified lawyer review.

## Data protection (e.g. GDPR, CCPA/CPRA, LGPD, Quebec Law 25, UAE PDPL, Saudi PDPL…)
- [ ] Identify your lawful basis for collecting name, phone, email, birthday day+month. Birthday **year is never stored**.
- [ ] **Service consent** (required) separate from **marketing consent** (optional, unticked, clearly worded). Record timestamp, channel, source, policy version. Keep revocation history.
- [ ] Confirm your privacy policy + terms text (we ship **placeholders clearly marked for legal review** in en/ar/fr). Update Google Place ID.
- [ ] Honor data subject requests: **export** (`/api/privacy/export`, admin CSV) + **deletion** (`/api/privacy/delete`, admin delete) which anonymize related records. Verify retention job `data-retention-cleanup` (default 24 months after last activity).
- [ ] No PII in logs, analytics, or staff WhatsApp messages. Analytics cookieless/consent-aware. OTP hashed, never logged.
- [ ] If operating in the EU/UK, assess whether you need a DPO, a data processing agreement with Supabase/Resend/WhatsApp/Anthropic, and transfer mechanisms for US processing. Check current local law + any required registration.
- [ ] Check local rules on **birthday data** + children (we store day+month only; do not collect minors without guardian consent).

## WhatsApp Business Platform
- [ ] Registered WhatsApp Business Account + verified phone number; display name approved.
- [ ] **Opt-in**: marketing messages require explicit opt-in; store consent. Keep transactional (OTP, gift code, order to staff, low-rating alert) separate from marketing; keep transactional templates **free of promotional content** (WhatsApp may reclassify mixed content as marketing).
- [ ] **Template approval**: submit every template (en/ar/fr) to Meta. Provide a **native Arabic + French speaker review** before submission. Track `approval_status` in admin. See `docs/WHATSAPP_TEMPLATES.md`.
- [ ] Template variables cannot contain line breaks; item lists inline with separators. One approved version per language per template.
- [ ] **Opt-out**: inbound STOP/UNSUBSCRIBE/ARRET/ARRÊT/إيقاف/إلغاء الاشتراك revokes immediately + ONE confirmation. Every marketing template has a "Stop offers" quick-reply. My Wallet opt-out toggle.
- [ ] **Quiet hours** 09:00-21:00 restaurant time; **frequency cap** (default 4/30d); **monthly budget** check. Confirm Meta pricing for your region/category.
- [ ] Webhook signature verification; provider tokens in secret storage; HTTPS only.
- [ ] No customer personal data in **staff** WhatsApp messages. Confirm staff numbers opted-in for your own alerts. (Groups API supported in design; not built.)
- [ ] Verify current official WhatsApp Business Platform docs; rules change.

## Google reviews
- [ ] We **never** gate/filter who sees the Google review option; **never reward** reviews; **never write/prefill/suggest review text**. Every customer sees both a private message to manager and the Google link.
- [ ] Confirm Google's review policy + that your Google Place ID is correct. We track `google_clicked` only.

## AI (Anthropic Claude)
- [ ] Server-side only API key; no secrets in client. Confirm Anthropic data-processing + retention terms; check model name + current docs.
- [ ] Menu + guest text treated as **untrusted**; AI cannot change prices, create/alter vouchers, or reveal system prompt. Prices/totals always server-recomputed.
- [ ] Session limits + rate limiting; allergen disclaimer always shown; never state allergen safety as fact.

## Machine translations
- [ ] AI-drafted translations are **draft** until a **human approves**; never publish unapproved; fallback to English. Native AR/FR review recommended.

## Operational
- [ ] HTTPS only; secure headers; CSRF where relevant; no secrets in client; RLS on every table; least-privilege service-role usage.
- [ ] Signed, revocable table tokens; signed expiring wallet links; rate limits; idempotent jobs + webhooks.
- [ ] Backups + restore test; deployment guide `docs/DEPLOYMENT.md`; pilot checklist `docs/PILOT_CHECKLIST.md`.
