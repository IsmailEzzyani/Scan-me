"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";

interface AnalyticsData {
  funnel: Array<{ name: string; count: number }>;
  perTemplate: Record<string, { sent: number; delivered: number; read: number; failed: number }>;
  langSplit: Record<string, number>;
  vouchersRedeemed30d: number;
  monthlyMarketingThisMonth: number;
}

export default function AdminAnalyticsPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/analytics");
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  if (!ready) return null;

  const maxFunnel = Math.max(1, ...(data?.funnel ?? []).map((f) => f.count));

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Analytics (30d)" onLogout={logout} />

      {loading || !data ? (
        <p className="py-8 text-center text-muted-foreground">Loading analytics…</p>
      ) : (
        <div className="grid gap-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="text-xs text-muted-foreground">Vouchers Redeemed (30d)</div>
              <div className="mt-1 text-3xl font-bold">{data.vouchersRedeemed30d}</div>
            </div>
            <div className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="text-xs text-muted-foreground">Marketing Messages (This Month)</div>
              <div className="mt-1 text-3xl font-bold">{data.monthlyMarketingThisMonth}</div>
            </div>
          </div>

          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <h2 className="mb-4 text-base font-bold">Conversion Funnel</h2>
            <div className="space-y-2.5">
              {data.funnel.map((step) => (
                <div key={step.name} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-4 font-mono text-muted-foreground sm:col-span-3">{step.name}</div>
                  <div className="col-span-6 h-3 overflow-hidden rounded-full bg-muted sm:col-span-7">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((step.count / maxFunnel) * 100)}%` }} />
                  </div>
                  <div className="col-span-2 text-right font-semibold">{step.count}</div>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-2xl border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-base font-bold">Customer Language Split</h2>
              {Object.keys(data.langSplit).length === 0 ? (
                <p className="text-sm text-muted-foreground">No customers yet.</p>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {Object.entries(data.langSplit).map(([loc, count]) => (
                    <div key={loc} className="rounded-xl border bg-background px-4 py-3 text-center">
                      <div className="text-xs uppercase text-muted-foreground">{loc}</div>
                      <div className="text-xl font-bold">{count}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border bg-card p-5 shadow-sm">
              <h2 className="mb-3 text-base font-bold">Message Delivery by Template</h2>
              {Object.keys(data.perTemplate).length === 0 ? (
                <p className="text-sm text-muted-foreground">No messages sent in the last 30 days.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {Object.entries(data.perTemplate).map(([tpl, s]) => (
                    <div key={tpl} className="flex items-center justify-between rounded-lg border bg-background px-3 py-2">
                      <span className="font-mono font-medium">{tpl}</span>
                      <span className="text-muted-foreground">
                        sent {s.sent} · deliv {s.delivered} · read {s.read} · fail {s.failed}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
