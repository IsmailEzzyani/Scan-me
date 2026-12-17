"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface TemplateInfo { key: string; category: string; variables: string[]; }
interface LogRow { id: string; provider: string; template_key: string; category: string; status: string; error: string | null; created_at: string; }

export default function AdminMessagesPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [sendingPaused, setSendingPaused] = useState(false);
  const [budget, setBudget] = useState(0);
  const [monthSpent, setMonthSpent] = useState(0);
  const [to, setTo] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/messages");
      if (res.ok) {
        const d = await res.json();
        const tpls: TemplateInfo[] = d.templates ?? [];
        setTemplates(tpls);
        setLogs(d.logs ?? []);
        setSendingPaused(Boolean(d.sendingPaused));
        setBudget(Number(d.config?.monthly_marketing_message_budget ?? 0));
        setMonthSpent(Number(d.monthSpent ?? 0));
        setTemplateKey((prev) => prev || tpls[0]?.key || "");
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function togglePause() {
    const next = !sendingPaused;
    const res = await authFetch("/api/admin/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_pause", paused: next }),
    });
    if (res.ok) {
      setSendingPaused(next);
      setNotice(next ? "ALL outbound sends paused." : "Outbound sends resumed.");
    }
  }

  async function sendTest(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const res = await authFetch("/api/admin/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test", to, template_key: templateKey }),
    });
    const d = await res.json().catch(() => ({}));
    setNotice(res.ok && d.ok ? "Test message sent." : "Send failed.");
    void load();
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Message Center" onLogout={logout} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-2xl border bg-card p-5 shadow-sm">
          <div>
            <div className="text-sm font-bold">Kill Switch</div>
            <div className="text-xs text-muted-foreground">
              {sendingPaused ? "All scheduled sends are currently HELD." : "Scheduled sends are active."}
            </div>
          </div>
          <Button variant={sendingPaused ? "default" : "destructive"} onClick={togglePause}>
            {sendingPaused ? "RESUME SENDS" : "PAUSE ALL SENDS"}
          </Button>
        </div>

        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <div className="text-xs text-muted-foreground">Monthly Marketing Budget</div>
          <div className="mt-1 text-2xl font-bold">
            {monthSpent} / {budget > 0 ? budget : "Unlimited"}
          </div>
        </div>
      </div>

      <form onSubmit={sendTest} className="mb-6 flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-5 shadow-sm">
        <label className="min-w-[200px] flex-1 text-xs font-medium">
          Staff WhatsApp Number (E.164)
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="+212600000000" required className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </label>
        <label className="min-w-[200px] flex-1 text-xs font-medium">
          Template
          <select value={templateKey} onChange={(e) => setTemplateKey(e.target.value)} className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm">
            {templates.map((t) => <option key={t.key} value={t.key}>{t.key} ({t.category})</option>)}
          </select>
        </label>
        <Button type="submit">Send Test</Button>
        {notice ? <span className="w-full text-xs font-medium text-primary">{notice}</span> : null}
      </form>

      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading messages…</p>
      ) : (
        <div className="grid gap-6">
          <section className="rounded-2xl border bg-card p-5 shadow-sm">
            <h2 className="mb-3 text-base font-bold">Templates ({templates.length})</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {templates.map((t) => (
                <div key={t.key} className="rounded-xl border bg-background p-3 text-xs">
                  <div className="font-semibold">{t.key}</div>
                  <div className="text-muted-foreground">Category: {t.category} · Vars: {t.variables.length}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="overflow-x-auto rounded-2xl border bg-card shadow-sm">
            <h2 className="border-b px-4 py-3 text-base font-bold">Message Log ({logs.length})</h2>
            {logs.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">No messages logged yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-muted/40 uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Time</th>
                    <th className="px-4 py-2.5">Template</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">Provider</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5 text-muted-foreground">{new Date(l.created_at).toLocaleString()}</td>
                      <td className="px-4 py-2.5 font-mono">{l.template_key}</td>
                      <td className="px-4 py-2.5">{l.category}</td>
                      <td className="px-4 py-2.5">{l.provider}</td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">{l.status}</span>
                        {l.error ? <span className="ml-2 text-destructive">{l.error}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
