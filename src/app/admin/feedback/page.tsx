"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";

interface FeedbackRow {
  id: string;
  rating: number;
  tags: string[];
  comment: string | null;
  private_to_manager: boolean;
  google_clicked: boolean;
  created_at: string;
}

export default function AdminFeedbackPage() {
  const { ready, authFetch, logout } = useStaffAuth();
  const [items, setItems] = useState<FeedbackRow[]>([]);
  const [stats, setStats] = useState({ total: 0, google_clicked: 0, low_rating: 0 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/feedback");
      if (res.ok) {
        const d = await res.json();
        setItems(d.feedback ?? []);
        if (d.stats) setStats(d.stats);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  if (!ready) return null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <AdminHeader title="Feedback Inbox" onLogout={logout} />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs text-muted-foreground">Total Responses</div>
          <div className="mt-1 text-2xl font-bold">{stats.total}</div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs text-muted-foreground">Google Review Clicks</div>
          <div className="mt-1 text-2xl font-bold">{stats.google_clicked}</div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs text-muted-foreground">Low Ratings (≤ 2★)</div>
          <div className="mt-1 text-2xl font-bold text-destructive">{stats.low_rating}</div>
        </div>
      </div>

      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading feedback…</p>
      ) : items.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No feedback submitted yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((f) => (
            <div key={f.id} className="rounded-2xl border bg-card p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-amber-600">{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</span>
                  {f.private_to_manager ? (
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">Private</span>
                  ) : null}
                  {f.google_clicked ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">Google clicked</span>
                  ) : null}
                </div>
                <span className="text-xs text-muted-foreground">{new Date(f.created_at).toLocaleString()}</span>
              </div>
              {f.tags.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {f.tags.map((tag) => (
                    <span key={tag} className="rounded-full border px-2.5 py-0.5 text-xs">{tag}</span>
                  ))}
                </div>
              ) : null}
              {f.comment ? <p className="mt-2 text-sm">{f.comment}</p> : null}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
