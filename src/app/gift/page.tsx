"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/QrCode";
import { z } from "zod";

interface SessionInfo { sessionId: string; slug?: string; tableNumber?: string; referralCode?: string; }

const DRAFT_KEY = "tg_gift_form_draft";
const CODES = ["+212", "+33", "+1", "+44", "+34", "+971"];

const ClaimSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().min(4),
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
  const [countryCode, setCountryCode] = useState("+212");
  const [form, setForm] = useState({
    name: "",
    phone: "",
    email: "",
    birthdayOptIn: false,
    birthdayDay: 1,
    birthdayMonth: 1,
    acceptTerms: false,
    marketingConsent: false,
    website: "", // honeypot
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [code, setCode] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [resendSec, setResendSec] = useState(0);
  const [gift, setGift] = useState<null | { code: string; validFrom: string; validTo: string; walletUrl: string; offer: string; status: string }>(null);
  const [giftStatus, setGiftStatus] = useState<string>("issued");
  const [devOutboxEnabled, setDevOutboxEnabled] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fullScreenQr, setFullScreenQr] = useState(false);

  // Restore saved form draft
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      if (saved && typeof saved === "object") {
        setForm((f) => ({ ...f, ...saved, website: "" }));
      }
    } catch {
      /* ignore */
    }
  }, []);

  function update<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm((f) => {
      const next = { ...f, [k]: v };
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...next, website: "" }));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  const fullPhone = form.phone.trim().startsWith("+")
    ? form.phone.trim()
    : `${countryCode}${form.phone.trim().replace(/^0+/, "")}`;

  useEffect(() => {
    if (resendSec <= 0) return;
    const tmr = setTimeout(() => setResendSec((s) => s - 1), 1000);
    return () => clearTimeout(tmr);
  }, [resendSec]);

  const submitOtpCode = useCallback(async (otpCode: string) => {
    if (!session?.sessionId || otpCode.length < 6 || sending) return;
    setOtpError(null);
    setSending(true);
    try {
      const res = await fetch("/api/gift/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session.sessionId, phone: fullPhone, code: otpCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setOtpError(res.status === 429 ? "Too many tries — wait 5 min or ask your waiter." : tc("error"));
        return;
      }

      const claimRes = await fetch("/api/gift/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: session.sessionId,
          verifiedToken: data.verifiedToken,
          name: form.name,
          phone: fullPhone,
          email: form.email || null,
          birthdayOptIn: form.birthdayOptIn,
          birthdayDay: form.birthdayOptIn ? form.birthdayDay : null,
          birthdayMonth: form.birthdayOptIn ? form.birthdayMonth : null,
          locale,
          acceptTerms: true,
          marketingConsent: form.marketingConsent,
          referralCode: session.referralCode ?? null,
          deviceFingerprint: navigator.userAgent.slice(0, 80),
          website: form.website,
        }),
      });
      const claim = await claimRes.json().catch(() => ({}));
      if (!claimRes.ok || !claim.ok) {
        setOtpError(claim.error ?? tc("error"));
        return;
      }

      try {
        localStorage.removeItem(DRAFT_KEY);
        if (claim.walletUrl) {
          sessionStorage.setItem("tg_wallet", claim.walletUrl);
          localStorage.setItem("tg_wallet", claim.walletUrl);
        }
      } catch {
        /* ignore */
      }

      setGiftStatus(claim.giftStatus);
      const v = claim.voucher;
      setGift(v ? { code: v.code, validFrom: v.valid_from, validTo: v.expires_at, walletUrl: claim.walletUrl, offer: "Free appetizer", status: v.status } : null);
      setStep("done");
    } catch {
      setOtpError(tc("error"));
    } finally {
      setSending(false);
    }
  }, [session, sending, fullPhone, form, locale, tc]);

  // WebOTP API auto-read on Android when on OTP step
  useEffect(() => {
    if (step !== "otp") return;
    const ac = new AbortController();
    const creds = navigator.credentials as unknown as {
      get?: (opts: unknown) => Promise<{ code?: string } | null>;
    };
    if (creds?.get) {
      creds
        .get({ otp: { transport: ["sms"] }, signal: ac.signal })
        .then((otp) => {
          if (otp?.code && /^\d{6}$/.test(otp.code)) {
            setCode(otp.code);
            void submitOtpCode(otp.code);
          }
        })
        .catch(() => {
          /* WebOTP unsupported or aborted */
        });
    }
    return () => ac.abort();
  }, [step, submitOtpCode]);

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    if (form.website.trim()) return;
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
      const res = await fetch("/api/gift/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session.sessionId, phone: fullPhone }),
      });
      if (res.status === 429) {
        setErrors({ form: "Too many tries — wait 5 min or ask your waiter." });
        return;
      }
      if (!res.ok) { setErrors({ phone: tc("error") }); return; }
      fetch("/api/dev/outbox").then((r) => setDevOutboxEnabled(r.ok)).catch(() => {});
      setResendSec(30);
      setStep("otp");
    } catch {
      setErrors({ form: tc("error") });
    } finally {
      setSending(false);
    }
  }

  async function resend(channel: "whatsapp" | "sms") {
    if (!session?.sessionId || resendSec > 0) return;
    await fetch("/api/gift/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: session.sessionId, phone: fullPhone, channel }),
    });
    setResendSec(30);
  }

  if (step === "done") {
    return (
      <AppShell>
        <section className="flex flex-col gap-4 py-4 text-center">
          <h1 className="text-2xl font-bold">
            {gift ? t("gift_title") : giftStatus === "already_consumed" ? t("already_consumed") : t("existing_gift")}
          </h1>
          {gift ? (
            <>
              <p className="font-semibold text-primary">Free appetizer</p>
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                Usable starting tomorrow · expires in 15 days
              </div>
              <div className="flex flex-col items-center rounded-2xl border bg-card p-5 shadow-sm">
                <div className="mb-3"><QrCode value={gift.code} size={172} alt={gift.code} /></div>
                <div className="ltr-num text-2xl font-bold tracking-widest" dir="ltr">{gift.code}</div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("valid_from")} {new Date(gift.validFrom).toLocaleDateString(locale)} {t("valid_to")} {new Date(gift.validTo).toLocaleDateString(locale)}
                </p>
                <div className="mt-3 flex w-full gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(gift.code).catch(() => {});
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                  >
                    {copied ? "Copied!" : "Copy code"}
                  </Button>
                  <Button type="button" variant="outline" className="flex-1" onClick={() => setFullScreenQr(true)}>
                    Show to waiter
                  </Button>
                </div>
              </div>
              <Button size="lg" variant="outline" onClick={() => router.push(gift.walletUrl.replace(/^https?:\/\/[^/]+/, ""))}>
                {t("open_wallet")}
              </Button>
            </>
          ) : null}
          <Button size="lg" onClick={() => router.push(`/menu?slug=${encodeURIComponent(slug)}`)}>{t("continue_menu")}</Button>
        </section>

        {fullScreenQr && gift ? (
          <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white p-6 text-center" onClick={() => setFullScreenQr(false)}>
            <QrCode value={gift.code} size={260} alt={gift.code} />
            <div className="ltr-num mt-4 text-3xl font-extrabold tracking-widest" dir="ltr">{gift.code}</div>
            <p className="mt-2 text-sm text-muted-foreground">Tap anywhere to close</p>
          </div>
        ) : null}
      </AppShell>
    );
  }

  if (step === "otp") {
    return (
      <AppShell>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitOtpCode(code);
          }}
          className="flex flex-col gap-4 py-6"
          noValidate
        >
          <h1 className="text-xl font-bold">{t("otp_title")}</h1>
          <p className="text-sm text-muted-foreground">{t("otp_hint")}</p>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(e) => {
              const clean = e.target.value.replace(/\D/g, "").slice(0, 6);
              setCode(clean);
              if (clean.length === 6) void submitOtpCode(clean);
            }}
            className="ltr-num rounded-xl border bg-card px-4 py-3 text-center text-2xl tracking-[0.5em]"
            dir="ltr"
            aria-label={t("otp_title")}
            required
          />
          {otpError ? <p role="alert" className="text-sm text-destructive">{otpError}</p> : null}
          <Button type="submit" size="lg" disabled={sending || code.length < 6}>{t("otp_verify")}</Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" disabled={resendSec > 0} onClick={() => resend("sms")}>
              {resendSec > 0 ? `${t("send_by_sms")} (${resendSec}s)` : t("send_by_sms")}
            </Button>
            <Button type="button" variant="outline" className="flex-1" disabled={resendSec > 0} onClick={() => resend("whatsapp")}>
              WhatsApp
            </Button>
          </div>
          <Button type="button" variant="ghost" onClick={() => setStep("form")}>{tc("back")}</Button>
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

        {/* Honeypot anti-bot field (never visible to humans) */}
        <input
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={form.website}
          onChange={(e) => update("website", e.target.value)}
          className="hidden"
          aria-hidden="true"
        />

        <label className="flex flex-col gap-1 text-sm">
          {t("name")}
          <input
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            className="rounded-lg border bg-card px-3 py-3"
            autoComplete="given-name"
            required
            aria-invalid={!!errors.name}
          />
          {errors.name ? <span className="text-xs text-destructive">{errors.name}</span> : null}
        </label>

        <div className="flex flex-col gap-1 text-sm">
          <div className="flex items-center justify-between">
            <span>{t("phone")}</span>
            <span className="text-xs text-muted-foreground">to send your gift on WhatsApp</span>
          </div>
          <div className="flex gap-2" dir="ltr">
            <select
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="rounded-lg border bg-card px-2 py-3 text-sm"
              aria-label="Country code"
            >
              {CODES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={(e) => update("phone", e.target.value)}
              className="ltr-num flex-1 rounded-lg border bg-card px-3 py-3"
              autoComplete="tel"
              placeholder="612 345 678"
              required
              aria-invalid={!!errors.phone}
            />
          </div>
          {errors.phone ? <span className="text-xs text-destructive">{errors.phone}</span> : null}
        </div>

        <label className="flex flex-col gap-1 text-sm">
          <span>{t("email")} <span className="text-xs text-muted-foreground">(optional)</span></span>
          <input
            type="email"
            value={form.email}
            onChange={(e) => update("email", e.target.value)}
            className="rounded-lg border bg-card px-3 py-3"
            autoComplete="email"
          />
        </label>

        <div className="rounded-xl border bg-card p-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={form.birthdayOptIn}
              onChange={(e) => update("birthdayOptIn", e.target.checked)}
              className="h-5 w-5"
            />
            <span>🎂 Add my birthday for a surprise (optional)</span>
          </label>
          {form.birthdayOptIn ? (
            <div className="mt-3 flex gap-2 text-sm">
              <label className="flex-1">
                {t("day")}
                <input type="number" min={1} max={31} value={form.birthdayDay} onChange={(e) => update("birthdayDay", Number(e.target.value))} className="mt-1 w-full rounded-md border px-3 py-2" />
              </label>
              <label className="flex-1">
                {t("month")}
                <input type="number" min={1} max={12} value={form.birthdayMonth} onChange={(e) => update("birthdayMonth", Number(e.target.value))} className="mt-1 w-full rounded-md border px-3 py-2" />
              </label>
            </div>
          ) : null}
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.acceptTerms} onChange={(e) => update("acceptTerms", e.target.checked)} className="mt-1 h-5 w-5" required />
          <span>{t("accept_terms")} (<Link href="/privacy" className="underline">{t("privacy")}</Link>, <Link href="/terms" className="underline">{t("terms")}</Link>)</span>
        </label>

        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={form.marketingConsent} onChange={(e) => update("marketingConsent", e.target.checked)} className="mt-1 h-5 w-5" />
          <span>{t("marketing_consent")}</span>
        </label>

        <Button type="submit" size="lg" disabled={sending}>{t("send_otp")}</Button>
      </form>
    </AppShell>
  );
}
