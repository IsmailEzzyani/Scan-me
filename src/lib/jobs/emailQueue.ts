// Enqueue background email + optional local drain. In production, a separate worker drains (npm run jobs queue). (queue)
import type { SupabaseClient } from "@supabase/supabase-js";
import { enqueue, processJobQueue } from "@/lib/queue";

export async function enqueueEmail(db: SupabaseClient, opts: { restaurantId?: string | null; to: string; subject: string; html: string; text?: string; idempotencyKey?: string }): Promise<void> {
  await enqueue(db, { type: "email", restaurantId: opts.restaurantId ?? null, payload: { to: opts.to, subject: opts.subject, html: opts.html, text: opts.text }, idempotencyKey: opts.idempotencyKey ?? null });
}

/** Local fallback: drain in-process so it works without a separate worker. Safe alongside a real worker (SKIP LOCKED + idempotency). */
export async function drainLocal(db: SupabaseClient): Promise<void> {
  try { await import("@/lib/jobs/handlers"); await processJobQueue(db, { limit: 5 }); } catch { /* never block caller */ }
}
