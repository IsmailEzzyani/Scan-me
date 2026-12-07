"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface ReferralRow {
  id: string;
  referrer_id: string;
  friend_id: string;
  status: string;
  reject_reason: string | null;
  flags: Record<string, unknown>;
  created_at: string;
}

export default function AdminReferralsPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [referrals, setReferrals] = useState<ReferralRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/referrals");
      if (res.ok) {
        const d = await res.json();
        setReferrals(d.referrals ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function act(id: string, action: "approve" | "reject") {
    const reason = action === "reject" ? (prompt("Reject reason?") ?? "") : undefined;
    const res = await authFetch("/api/admin/referrals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action, reason }),
    });
    if (res.ok) void load();
  }

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Referrals" onLogout={logout} />
      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading referrals…</p>
      ) : referrals.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No referrals yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {referrals.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-4 shadow-sm">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold">{r.status}</span>
                  <span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
                </div>
                <div className="mt-1 font-mono text-xs text-muted-foreground">
                  Referrer: {r.referrer_id} · Friend: {r.friend_id}
                </div>
                {Object.keys(r.flags ?? {}).length > 0 ? (
                  <div className="mt-1 text-xs text-amber-700">Flags: {JSON.stringify(r.flags)}</div>
                ) : null}
                {r.reject_reason ? <div className="mt-1 text-xs text-destructive">Reason: {r.reject_reason}</div> : null}
              </div>
              {r.status !== "rewarded" && r.status !== "rejected" ? (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => act(r.id, "approve")}>Approve</Button>
                  <Button size="sm" variant="destructive" onClick={() => act(r.id, "reject")}>Reject</Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
