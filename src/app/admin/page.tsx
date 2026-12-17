"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";

interface OverviewData {
  kpis: {
    ordersToday: number;
    guestsToday: number;
    vouchersRedeemedToday: number;
    voucherValueToday: number;
    avgAckSeconds: number | null;
    escalationsOpen: number;
    feedbackAvg: number | null;
    googleClicksToday: number;
  };
  trend: Array<{ date: string; orders: number }>;
  alerts: Array<{ id: string; kind: string; payload: Record<string, unknown>; created_at: string }>;
  sendingPaused: boolean;
}

export default function AdminHome() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [data, setData] = useState<OverviewData | null>(null);

  const load = useCallback(async () => {
    const res = await authFetch("/api/admin/overview");
    if (res.ok) setData(await res.json());
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  if (!ready) return null;

  const maxTrend = Math.max(1, ...(data?.trend ?? []).map((t) => t.orders));

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <AdminHeader title="Manager Overview" alertCount={data?.alerts.length ?? 0} onLogout={logout} />

      {data?.sendingPaused ? (
        <div className="mb-5 rounded-xl bg-destructive px-4 py-3 text-sm font-bold text-destructive-foreground">
          ⚠ ALL OUTBOUND MESSAGES ARE PAUSED. Go to Messages to resume.
        </div>
      ) : null}

      {data ? (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Orders Today" value={String(data.kpis.ordersToday)} />
            <Kpi label="New Guests Today" value={String(data.kpis.guestsToday)} />
            <Kpi label="Vouchers Redeemed" value={String(data.kpis.vouchersRedeemedToday)} />
            <Kpi label="Avg Ack Time" value={data.kpis.avgAckSeconds !== null ? `${data.kpis.avgAckSeconds}s` : "—"} />
            <Kpi label="Open Escalations" value={String(data.kpis.escalationsOpen)} danger={data.kpis.escalationsOpen > 0} />
            <Kpi label="Feedback Avg" value={data.kpis.feedbackAvg !== null ? `${data.kpis.feedbackAvg}★` : "—"} />
            <Kpi label="Google Clicks" value={String(data.kpis.googleClicksToday)} />
            <Kpi label="Redeemed Bill Value" value={(data.kpis.voucherValueToday / 100).toFixed(2)} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border bg-card p-5 shadow-sm">
              <h2 className="mb-4 text-base font-bold">7-Day Order Trend</h2>
              <div className="flex h-36 items-end gap-2">
                {data.trend.map((d) => (
                  <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-xs font-semibold">{d.orders}</span>
                    <div
                      className="w-full rounded-t-md bg-primary/85"
                      style={{ height: `${Math.max(8, Math.round((d.orders / maxTrend) * 96))}px` }}
                    />
                    <span className="text-[10px] text-muted-foreground">{d.date.slice(5)}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border bg-card p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-bold">What Needs Attention Now</h2>
                <Link href="/admin/alerts" className="text-xs font-medium text-primary hover:underline">
                  View all
                </Link>
              </div>
              {data.alerts.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">All clear — no open alerts.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {data.alerts.slice(0, 5).map((a) => (
                    <li key={a.id} className="flex items-center justify-between rounded-lg border bg-background p-2.5">
                      <div>
                        <span className="font-semibold uppercase text-destructive">{a.kind}</span>
                        <span className="ml-2 text-muted-foreground">{JSON.stringify(a.payload)}</span>
                      </div>
                      <span className="text-muted-foreground">{new Date(a.created_at).toLocaleTimeString()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : (
        <p className="py-12 text-center text-muted-foreground">Loading overview…</p>
      )}
    </main>
  );
}

function Kpi({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${danger ? "text-destructive" : ""}`}>{value}</div>
    </div>
  );
}
