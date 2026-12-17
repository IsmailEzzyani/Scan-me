"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

const KINDS = ["escalation", "low_feedback", "budget_80", "template_rejected", "referral_pending", "redemption_failure_spike"];

interface AlertEvent {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  created_at: string;
  acked_at: string | null;
}

interface AlertRule {
  kind: string;
  enabled: boolean;
}

export default function AdminAlertsPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [rules, setRules] = useState<AlertRule[]>([]);

  const load = useCallback(async () => {
    const res = await authFetch("/api/admin/alerts");
    if (res.ok) {
      const d = await res.json();
      setEvents(d.events ?? []);
      setRules(d.rules ?? []);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function ack(id: string) {
    await authFetch("/api/admin/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ack", id }),
    });
    void load();
  }

  async function toggleRule(kind: string, enabled: boolean) {
    await authFetch("/api/admin/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_rule", kind, enabled }),
    });
    void load();
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Alerts Center" onLogout={logout} />

      <section className="mb-6 rounded-2xl border bg-card p-5 shadow-sm">
        <h2 className="mb-3 text-base font-bold">Alert Rules</h2>
        <div className="flex flex-wrap gap-3">
          {KINDS.map((k) => {
            const r = rules.find((x) => x.kind === k);
            const enabled = r ? r.enabled : true;
            return (
              <label key={k} className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-xs font-medium">
                <input type="checkbox" checked={enabled} onChange={(e) => toggleRule(k, e.target.checked)} className="h-4 w-4" />
                {k}
              </label>
            );
          })}
        </div>
      </section>

      <div className="space-y-2.5">
        {events.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">No alert events yet.</p>
        ) : events.map((ev) => (
          <div key={ev.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-sm">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-destructive/10 px-2 py-0.5 text-xs font-bold uppercase text-destructive">{ev.kind}</span>
                <span className="text-xs text-muted-foreground">{new Date(ev.created_at).toLocaleString()}</span>
              </div>
              <pre className="mt-1 text-xs text-muted-foreground">{JSON.stringify(ev.payload)}</pre>
            </div>
            {ev.acked_at ? (
              <span className="text-xs font-medium text-emerald-700">Acked</span>
            ) : (
              <Button size="sm" onClick={() => ack(ev.id)}>Acknowledge</Button>
            )}
          </div>
        ))}
      </div>
    </main>
  );
}
