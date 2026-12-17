"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/staff/AdminNav";
import { useStaffAuth } from "@/components/staff/useStaffAuth";
import { Button } from "@/components/ui/button";

interface FeedbackRow {
  id: string;
  rating: number;
  tags: string[];
  comment: string | null;
  private_to_manager: boolean;
  google_clicked: boolean;
  handled_at: string | null;
  manager_note: string | null;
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
        const list: FeedbackRow[] = d.feedback ?? [];
        // Pin unhandled low ratings (<3) to top
        list.sort((a, b) => {
          const aPin = a.rating < 3 && !a.handled_at ? 1 : 0;
          const bPin = b.rating < 3 && !b.handled_at ? 1 : 0;
          return bPin - aPin;
        });
        setItems(list);
        if (d.stats) setStats(d.stats);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  async function markHandled(id: string) {
    const managerNote = prompt("Manager note (optional):") ?? "";
    await authFetch("/api/admin/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, managerNote }),
    });
    void load();
  }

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
          <div className="text-xs text-muted-foreground">Low Ratings (&lt; 3★)</div>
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
            <div key={f.id} className={`rounded-2xl border bg-card p-4 shadow-sm ${f.rating < 3 && !f.handled_at ? "border-destructive" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-amber-600">{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</span>
                  {f.private_to_manager ? <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">Private</span> : null}
                  {f.google_clicked ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">Google clicked</span> : null}
                  {f.handled_at ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Handled</span> : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{new Date(f.created_at).toLocaleString()}</span>
                  {!f.handled_at ? <Button size="sm" variant="outline" onClick={() => markHandled(f.id)}>Mark Handled</Button> : null}
                </div>
              </div>
              {f.tags.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {f.tags.map((tag) => (
                    <span key={tag} className="rounded-full border px-2.5 py-0.5 text-xs">{tag}</span>
                  ))}
                </div>
              ) : null}
              {f.comment ? <p className="mt-2 text-sm">{f.comment}</p> : null}
              {f.manager_note ? <p className="mt-2 text-xs text-muted-foreground">Note: {f.manager_note}</p> : null}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
