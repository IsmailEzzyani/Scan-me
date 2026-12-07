"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

export default function AdminSettingsPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [currency, setCurrency] = useState("USD");
  const [googlePlaceId, setGooglePlaceId] = useState("");
  const [configObj, setConfigObj] = useState<Record<string, unknown>>({});
  const [rawJson, setRawJson] = useState("");
  const [showRaw, setShowRaw] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/settings");
      if (res.ok) {
        const d = await res.json();
        const r = d.restaurant ?? {};
        setName(r.name ?? "");
        setTimezone(r.timezone ?? "UTC");
        setCurrency(r.currency ?? "USD");
        setGooglePlaceId(r.google_place_id ?? "");
        const cfg = (r.config ?? {}) as Record<string, unknown>;
        setConfigObj(cfg);
        setRawJson(JSON.stringify(cfg, null, 2));
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  function setCfg(key: string, val: unknown) {
    setConfigObj((prev) => {
      const next = { ...prev, [key]: val };
      setRawJson(JSON.stringify(next, null, 2));
      return next;
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    let parsedConfig = configObj;
    if (showRaw) {
      try {
        parsedConfig = JSON.parse(rawJson);
      } catch {
        setMsg("Invalid JSON in advanced config.");
        return;
      }
    }
    const res = await authFetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        timezone,
        currency,
        google_place_id: googlePlaceId || null,
        config: parsedConfig,
      }),
    });
    setMsg(res.ok ? "Settings saved." : "Error saving settings.");
    if (res.ok) void load();
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <AdminHeader title="Restaurant Settings" onLogout={logout} />

      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading settings…</p>
      ) : (
        <form onSubmit={save} className="space-y-6">
          <section className="grid gap-4 rounded-2xl border bg-card p-5 shadow-sm sm:grid-cols-2">
            <h2 className="text-base font-bold sm:col-span-2">General</h2>
            <label className="text-xs font-medium">
              Restaurant Name
              <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Timezone (IANA)
              <input value={timezone} onChange={(e) => setTimezone(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Currency (ISO 4217)
              <input value={currency} onChange={(e) => setCurrency(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Google Place ID
              <input value={googlePlaceId} onChange={(e) => setGooglePlaceId(e.target.value)} placeholder="ChIJ..." className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
          </section>

          <section className="grid gap-4 rounded-2xl border bg-card p-5 shadow-sm sm:grid-cols-2">
            <h2 className="text-base font-bold sm:col-span-2">Gift, Birthday, Referral & Limits</h2>
            <label className="text-xs font-medium">
              Welcome Gift Offer Name
              <input value={String(configObj.gift_offer_name ?? "")} onChange={(e) => setCfg("gift_offer_name", e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Gift Validity (days)
              <input type="number" value={Number(configObj.gift_validity_days ?? 15)} onChange={(e) => setCfg("gift_validity_days", Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Birthday Discount (%)
              <input type="number" value={Number(configObj.birthday_benefit_percent ?? 20)} onChange={(e) => setCfg("birthday_benefit_percent", Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Referral Reward (%)
              <input type="number" value={Number(configObj.referral_reward_percent ?? 10)} onChange={(e) => setCfg("referral_reward_percent", Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Order Escalation Timeout (sec)
              <input type="number" value={Number(configObj.order_ack_timeout_seconds ?? 90)} onChange={(e) => setCfg("order_ack_timeout_seconds", Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium">
              Monthly Marketing Budget (0 = unlimited)
              <input type="number" value={Number(configObj.monthly_marketing_message_budget ?? 0)} onChange={(e) => setCfg("monthly_marketing_message_budget", Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            </label>

            <div className="flex flex-wrap gap-5 pt-2 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(configObj.birthday_enabled)} onChange={(e) => setCfg("birthday_enabled", e.target.checked)} className="h-4 w-4" />
                Birthday offers
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(configObj.referral_enabled)} onChange={(e) => setCfg("referral_enabled", e.target.checked)} className="h-4 w-4" />
                Referral program
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(configObj.one_voucher_per_bill)} onChange={(e) => setCfg("one_voucher_per_bill", e.target.checked)} className="h-4 w-4" />
                One voucher per bill
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(configObj.winback_enabled)} onChange={(e) => setCfg("winback_enabled", e.target.checked)} className="h-4 w-4" />
                Winback messages
              </label>
            </div>
          </section>

          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <button type="button" onClick={() => setShowRaw((s) => !s)} className="text-xs font-semibold text-primary underline">
              {showRaw ? "Hide Raw Config JSON" : "Show Raw Config JSON"}
            </button>
            {showRaw ? (
              <textarea value={rawJson} onChange={(e) => setRawJson(e.target.value)} rows={16} className="mt-3 w-full rounded-lg border bg-background p-3 font-mono text-xs" />
            ) : null}
          </section>

          {msg ? <p className="text-sm font-medium text-primary">{msg}</p> : null}
          <Button type="submit" size="lg">Save Settings</Button>
        </form>
      )}
    </main>
  );
}
