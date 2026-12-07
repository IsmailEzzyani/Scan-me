"use client";

import { useState, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/QrCode";
import { z } from "zod";

interface SessionInfo { sessionId: string; slug?: string; tableNumber?: string; referralCode?: string; }

const ClaimSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().min(3),
  email: z.string().email(),
  birthdayDay: z.number().int().min(1).max(31),
  birthdayMonth: z.number().int().min(1).max(12),
  acceptTerms: z.literal(true),
  marketingConsent: z.boolean(),
});

export default function GiftPage() {
  const t = useTranslations("gift");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const search = useSearchParams();
  const slug = search.get("slug") ?? "";

  const session: SessionInfo | null = useMemo(() => {
    try { return JSON.parse(sessionStorage.getItem("tg_session") ?? "null"); } catch { return null; }
  }, []);

  const [step, setStep] = useState<"form" | "otp" | "done">("form");
  const [form, setForm] = useState({ name: "", phone: "", email: "", birthdayDay: 1, birthdayMonth: 1, acceptTerms: false, marketingConsent: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [code, setCode] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [gift, setGift] = useState<null | { code: string; validFrom: string; validTo: string; walletUrl: string; offer: string; status: string }>(null);
  const [giftStatus, setGiftStatus] = useState<string>("issued");
  const [devOutboxEnabled, setDevOutboxEnabled] = useState(false);

  function update<K extends keyof typeof form>(k: K, v: (typeof form)[K]) { setForm((f) => ({ ...f, [k]: v })); }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    const parsed = ClaimSchema.safeParse(form);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) errs[String(issue.path[0])] = issue.message;
      setErrors(errs);
      return;
    }
    if (!session?.sessionId) { setErrors({ form: t("invalid_token") }); return; }
    setSending(true);
    try {
      const res = await fetch("/api/gift/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: session.sessionId, phone: form.phone }) });
      if (!res.ok) { setErrors({ phone: tc("error") }); return; }
      fetch("/api/dev/outbox").then((r) => setDevOutboxEnabled(r.ok)).catch(() => {});
      setStep("otp");
    } catch { setErrors({ form: tc("error") }); } finally { setSending(false); }
  }

  async function sendBySms() {
    if (!session?.sessionId) return;
    await fetch("/api/gift/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: session.sessionId, phone: form.phone, channel: "sms" }) });
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!session?.sessionId) return;
    setOtpError(null); setSending(true);
    try {
      const res = await fetch("/api/gift/verify-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: session.sessionId, phone: form.phone, code }) });
      const data = await res.json();
      if (!res.ok || !data.ok) { setOtpError(tc("error")); return; }

      // claim
      const claimRes = await fetch("/api/gift/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: session.sessionId,
          verifiedToken: data.verifiedToken,
          name: form.name, phone: form.phone, email: form.email,
          birthdayDay: form.birthdayDay, birthdayMonth: form.birthdayMonth,
          locale, acceptTerms: true, marketingConsent: form.marketingConsent,
          referralCode: session.referralCode ?? null, deviceFingerprint: navigator.userAgent.slice(0, 80),
        }),
      });
      const claim = await claimRes.json();
      if (!claimRes.ok || !claim.ok) { setOtpError(claim.error ?? tc("error")); return; }

      setGiftStatus(claim.giftStatus);
      const v = claim.voucher;
      setGift(v ? { code: v.code, validFrom: v.valid_from, validTo: v.expires_at, walletUrl: claim.walletUrl, offer: "Free appetizer", status: v.status } : null);
      setStep("done");
      if (claim.walletUrl) sessionStorage.setItem("tg_wallet", claim.walletUrl);
    } catch { setOtpError(tc("error")); } finally { setSending(false); }
  }

  if (step === "done") {
    return (
      <AppShell>
        <section className="flex flex-col gap-4 py-6 text-center">
          <h1 className="text-2xl font-bold">{gift ? t("gift_title") : (giftStatus === "already_consumed" ? t("already_consumed") : t("existing_gift"))}</h1>
          {gift ? (
            <>
              <p className="font-semibold">Free appetizer</p>
              <div className="flex flex-col items-center rounded-xl border bg-card p-5 shadow-sm">
                <div className="mb-3"><QrCode value={gift.code} size={152} alt={gift.code} /></div>
                <div className="ltr-num text-2xl font-bold tracking-widest" dir="ltr">{gift.code}</div>
                <p className="mt-2 text-sm text-muted-foreground">{t("valid_from")} {new Date(gift.validFrom).toLocaleDateString(locale)} {t("valid_to")} {new Date(gift.validTo).toLocaleDateString(locale)}</p>
                <p className="mt-1 text-sm">{t("show_waiter")}</p>
              </div>
              <Button size="lg" variant="outline" onClick={() => router.push(gift.walletUrl.replace(/^https?:\/\/[^/]+/, ""))}>{t("open_wallet")}</Button>
            </>
          ) : null}
          <Button size="lg" onClick={() => router.push(`/menu?slug=${encodeURIComponent(slug)}`)}>{t("continue_menu")}</Button>
        </section>
      </AppShell>
    );
  }

  if (step === "otp") {
    return (
      <AppShell>
        <form onSubmit={verifyOtp} className="flex flex-col gap-4 py-6" noValidate>
          <h1 className="text-xl font-bold">{t("otp_title")}</h1>
          <p className="text-sm text-muted-foreground">{t("otp_hint")}</p>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="ltr-num rounded-md border px-4 py-3 text-center text-2xl tracking-[0.5em]" dir="ltr" aria-label={t("otp_title")} required />
          {otpError ? <p role="alert" className="text-sm text-destructive">{otpError}</p> : null}
          <Button type="submit" size="lg" disabled={sending || code.length < 6}>{t("otp_verify")}</Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={sendBySms}>{t("send_by_sms")}</Button>
            <Button type="button" variant="ghost" className="flex-1" onClick={() => setStep("form")}>{tc("back")}</Button>
          </div>
          {devOutboxEnabled ? (
            <p className="text-center text-xs text-muted-foreground">
              Mock mode: <Link href="/dev/outbox" target="_blank" className="underline">view OTP in Dev Outbox</Link>
            </p>
          ) : null}
        </form>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <form onSubmit={submitForm} className="flex flex-col gap-4 py-4" noValidate>
        <h1 className="text-xl font-bold">{t("headline")}</h1>
        {errors.form ? <p role="alert" className="text-sm text-destructive">{errors.form}</p> : null}

        <label className="flex flex-col gap-1 text-sm">
          {t("name")}
          <input value={form.name} onChange={(e) => update("name", e.target.value)} className="rounded-md border px-3 py-3" autoComplete="name" required aria-invalid={!!errors.name} />
          {errors.name ? <span className="text-xs text-destructive">{errors.name}</span> : null}
        </label>

        <label className="flex flex-col gap-1 text-sm">
          {t("phone")}
          <input type="tel" inputMode="tel" value={form.phone} onChange={(e) => update("phone", e.target.value)} className="ltr-num rounded-md border px-3 py-3" dir="ltr" autoComplete="tel" placeholder="+1 555 123 4567" required aria-invalid={!!errors.phone} />
          {errors.phone ? <span className="text-xs text-destructive">{errors.phone}</span> : null}
        </label>

        <label className="flex flex-col gap-1 text-sm">
          {t("email")}
          <input type="email" value={form.email} onChange={(e) => update("email", e.target.value)} className="rounded-md border px-3 py-3" autoComplete="email" required aria-invalid={!!errors.email} />
          {errors.email ? <span className="text-xs text-destructive">{errors.email}</span> : null}
        </label>

        <fieldset className="flex flex-col gap-1 text-sm">
          <legend>{t("birthday")}</legend>
          <div className="flex gap-2">
            <label className="flex-1">{t("day")}
              <input type="number" min={1} max={31} value={form.birthdayDay} onChange={(e) => update("birthdayDay", Number(e.target.value))} className="mt-1 w-full rounded-md border px-3 py-3" />
            </label>
            <label className="flex-1">{t("month")}
              <input type="number" min={1} max={12} value={form.birthdayMonth} onChange={(e) => update("birthdayMonth", Number(e.target.value))} className="mt-1 w-full rounded-md border px-3 py-3" />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">Only day and month are stored.</p>
        </fieldset>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.acceptTerms} onChange={(e) => update("acceptTerms", e.target.checked)} className="mt-1 h-5 w-5" required />
          <span>{t("accept_terms")} (<Link href="/privacy" className="underline">{t("privacy")}</Link>, <Link href="/terms" className="underline">{t("terms")}</Link>)</span>
        </label>

        {/* optional, NOT pre-ticked, clearly worded */}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.marketingConsent} onChange={(e) => update("marketingConsent", e.target.checked)} className="mt-1 h-5 w-5" />
          <span>{t("marketing_consent")}</span>
        </label>

        <Button type="submit" size="lg" disabled={sending}>{t("send_otp")}</Button>
      </form>
    </AppShell>
  );
}
