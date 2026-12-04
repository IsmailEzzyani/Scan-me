# Pilot checklist + rollout

## Pilot (3-5 tables, 2 weeks)
- [ ] Print QR for 3-5 tables (`/api/admin/qr-pdf`); place + test scan in en/ar/fr on a real phone.
- [ ] Confirm staff WhatsApp numbers; test `staff_new_order` + `OK n` / `تم n` / `REÇU n` ack + 90s escalation.
- [ ] Staff trained on board + redemption (scan/enter code, bill total, one-voucher-per-bill) + PIN.
- [ ] Run a welcome-gift claim end-to-end; verify OTP (mock in dev; real WhatsApp auth template in pilot); verify gift code delivered (WhatsApp + email); verify wallet.
- [ ] Redeem a gift at the counter; confirm audit log; confirm referral reward only after friend's gift redeemed.
- [ ] Verify marketing off by default; test STOP opt-out; test quiet hours + freq cap; test budget.
- [ ] Feedback; low-rating inbox; Google link for all.
- [ ] Watch `/admin/analytics`; `/admin/messages`; error logs.

## Rollout
- [ ] Compliance checklist signed off (`docs/COMPLIANCE_CHECKLIST.md`).
- [ ] Real providers on; templates approved (en/ar/fr); webhook secured.
- [ ] Secrets rotated; HTTPS; RLS verified; backups.
- [ ] Legal-reviewed privacy/terms (en/ar/fr).
- [ ] Google Place ID set.
- [ ] Expand tables after 2-week pilot review.
