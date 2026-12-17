"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { AppShell } from "@/components/AppShell";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Button } from "@/components/ui/button";
import { QrCode } from "@/components/QrCode";

interface Voucher { id: string; code: string; type: string; status: string; valid_from: string; expires_at: string; benefit_type: string; benefit_value: number; }

function Wallet() {
  const t = useTranslations("wallet");
  const tc = useTranslations("common");
  const locale = useLocale();
  const search = useSearchParams();
  const token = search.get("token") ?? "";
  const [data, setData] = useState<null | { customer: { name: string }; vouchers: Voucher[]; referral: { code: string; url: string | null }; marketingConsent: boolean }>(null);
  const [email, setEmail] = useState("");
  const [channelPref, setChannelPref] = useState<"whatsapp" | "sms">("whatsapp");
  const [prefMsg, setPrefMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/wallet?token=${encodeURIComponent(token)}`);
        if (!res.ok) { if (!cancelled) setError(res.status === 401 ? "expired" : tc("error")); return; }
        const d = await res.json();
        if (!cancelled) setData(d);
      } catch { if (!cancelled) setError(tc("error")); } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [token, tc]);

  async function toggleOptOut(optOut: boolean) {
    await fetch("/api/wallet/opt-out", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, optOut }) });
    const res = await fetch(`/api/wallet?token=${encodeURIComponent(token)}`);
    if (res.ok) setData(await res.json());
  }

  async function savePreferences(snoozeDays?: number) {
    setPrefMsg(null);
    const res = await fetch("/api/me/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        ...(email.trim() ? { email: email.trim() } : {}),
        channelPreference: channelPref,
        ...(snoozeDays !== undefined ? { snoozeDays } : {}),
      }),
    });
    setPrefMsg(res.ok ? (snoozeDays ? "Offers snoozed for 30 days." : "Preferences saved.") : "Could not save preferences.");
  }

  if (loading) return <AppShell><p className="py-12 text-center text-muted-foreground">{tc("loading")}</p></AppShell>;
  if (error === "expired") return <AppShell><div className="py-12 text-center"><p>Your link expired. Renew via OTP at your table.</p></div></AppShell>;
  if (error) return <AppShell><p role="alert" className="py-12 text-center text-destructive">{error}</p></AppShell>;

  const waShare = data?.referral.url
    ? `https://wa.me/?text=${encodeURIComponent(shareText(locale, data.referral.url))}`
    : "#";

  return (
    <AppShell allergen={false}>
      <div className="flex flex-col gap-5 py-2">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">{t("title")}</h1>
          <LanguageSwitcher />
        </div>

        <section>
          <h2 className="mb-2 font-semibold">{t("vouchers")}</h2>
          {data?.vouchers.length === 0 ? <p className="text-sm text-muted-foreground">{t("no_vouchers")}</p> : (
            <ul className="flex flex-col gap-3">
              {data?.vouchers.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm">
                  <div className="min-w-0 flex-1">
                    <div className="ltr-num text-xl font-bold tracking-wider" dir="ltr">{v.code}</div>
                    <div className="mt-1 text-sm text-muted-foreground">{v.type} · {benefit(v)}</div>
                    <div className="mt-0.5 text-xs font-semibold text-primary">
                      {v.status === "scheduled" ? "Usable tomorrow" : v.status}
                    </div>
                    <div className="text-xs text-muted-foreground">{t("scheduled")} {new Date(v.valid_from).toLocaleDateString(locale)} · {t("expires")} {new Date(v.expires_at).toLocaleDateString(locale)}</div>
                  </div>
                  <QrCode value={v.code} size={96} alt={v.code} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {data?.referral.url ? (
          <section className="rounded-2xl border bg-card p-4 shadow-sm">
            <h2 className="mb-1 font-semibold">{t("referral")}</h2>
            <p className="ltr-num break-all text-xs text-muted-foreground" dir="ltr">{data.referral.url}</p>
            <a href={waShare} target="_blank" rel="noopener noreferrer" className="mt-3 block">
              <Button className="w-full">{t("share_whatsapp")}</Button>
            </a>
          </section>
        ) : null}

        <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold">Preferences &amp; Receipts</h2>
          <label className="block text-xs">
            Add email for receipts (optional)
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="you@example.com" className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
          </label>
          <div className="flex items-center gap-2 text-xs">
            <span>Channel:</span>
            <button type="button" onClick={() => setChannelPref("whatsapp")} className={`rounded-full border px-3 py-1 ${channelPref === "whatsapp" ? "bg-primary text-primary-foreground" : ""}`}>WhatsApp</button>
            <button type="button" onClick={() => setChannelPref("sms")} className={`rounded-full border px-3 py-1 ${channelPref === "sms" ? "bg-primary text-primary-foreground" : ""}`}>SMS</button>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="flex-1" onClick={() => savePreferences()}>Save</Button>
            <Button size="sm" variant="outline" className="flex-1" onClick={() => savePreferences(30)}>Snooze 30 days</Button>
          </div>
          {prefMsg ? <p className="text-xs font-medium text-primary">{prefMsg}</p> : null}
        </section>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!data?.marketingConsent} onChange={(e) => toggleOptOut(e.target.checked)} className="h-5 w-5" />
          {t("opt_out")}
        </label>

        <div className="flex flex-col gap-2">
          <a href={`/api/privacy/export?token=${encodeURIComponent(token)}`} className="block"><Button variant="outline" className="w-full">{t("download_data")}</Button></a>
          <Button variant="destructive" onClick={async () => { if (confirm("Delete your data?")) { await fetch(`/api/privacy/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) }); } }}>{t("delete_data")}</Button>
        </div>
      </div>
    </AppShell>
  );
}

function benefit(v: Voucher): string {
  if (v.benefit_type === "free_item") return "free item";
  if (v.benefit_type === "percent") return `${v.benefit_value}% off`;
  return `${v.benefit_value} off`;
}
function shareText(locale: string, url: string): string {
  if (locale === "ar") return `تعال معي! امسح واحصل على هدية. ${url}`;
  if (locale === "fr") return `Viens avec moi ! Scannez et recevez un cadeau. ${url}`;
  return `Come with me! Scan and get a gift. ${url}`;
}

export default function MePage() {
  return <Suspense fallback={<div className="p-8 text-center">Loading…</div>}><Wallet /></Suspense>;
}
