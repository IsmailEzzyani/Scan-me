// Background job queue. Enqueue slow jobs; worker processes. Idempotent + retry + dead-letter. (queue + horizontal scaling)
// Backed by `job_queue` table; multi-worker safe (FOR UPDATE SKIP LOCKED). service_role only.

import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { logger } from "./logging";

export type JobType = "email" | "photo-resize" | "dispatch-message" | "retention" | "custom";

export interface Job {
  id: string;
  restaurant_id: string | null;
  type: string;
  payload: Record<string, unknown>;
  status: string;
  run_at: string;
  attempts: number;
  max_attempts: number;
  idempotency_key: string | null;
}

export type JobHandler = (job: Job, db: SupabaseClient) => Promise<void>;

export interface EnqueueInput {
  type: JobType | string;
  payload: Record<string, unknown>;
  restaurantId?: string | null;
  runAt?: Date;
  idempotencyKey?: string | null;
  maxAttempts?: number;
}

/** Enqueue a slow job. Idempotent when idempotencyKey provided. */
export async function enqueue(db: SupabaseClient, input: EnqueueInput): Promise<{ ok: boolean; id?: string }> {
  const row = {
    restaurant_id: input.restaurantId ?? null,
    type: input.type,
    payload: input.payload,
    run_at: (input.runAt ?? new Date()).toISOString(),
    idempotency_key: input.idempotencyKey ?? null,
    max_attempts: input.maxAttempts ?? 5,
    status: "queued",
  };
  const { data, error } = await db.from("job_queue").insert(row).select("id").maybeSingle();
  if (error) {
    // unique violation on idempotency_key => already enqueued; treat as success
    if ((error as { code?: string }).code === "23505") return { ok: true };
    logger.error("enqueue failed", { type: input.type, error: error.message });
    return { ok: false };
  }
  return { ok: true, id: data?.id };
}

const handlers = new Map<string, JobHandler>();
export function registerJobHandler(type: string, handler: JobHandler): void { handlers.set(type, handler); }

export interface ProcessOptions {
  type?: string;
  limit?: number;
  worker?: string;
}

/** Process due jobs. Safe to run multiple workers (SKIP LOCKED). Retry w/ backoff; dead-letter after max_attempts. */
export async function processJobQueue(db: SupabaseClient, opts: ProcessOptions = {}): Promise<{ processed: number; done: number; failed: number }> {
  const worker = opts.worker ?? `worker-${randomUUID().slice(0, 8)}`;
  const limit = opts.limit ?? 10;
  const summary = { processed: 0, done: 0, failed: 0 };

  // claim atomically
  const { data: claimed, error } = await db.rpc("claim_jobs", { p_type: opts.type ?? null, p_limit: limit, p_worker: worker });
  if (error) { logger.error("claim_jobs failed", { error: error.message }); return summary; }

  for (const job of (claimed ?? []) as Job[]) {
    summary.processed++;
    const handler = handlers.get(job.type);
    if (!handler) { await markFailed(db, job, "no_handler", true); summary.failed++; continue; }
    try {
      await handler(job, db);
      await db.from("job_queue").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", job.id);
      summary.done++;
    } catch (e) {
      await markFailed(db, job, e instanceof Error ? e.message : String(e), false);
      summary.failed++;
    }
  }
  return summary;
}

async function markFailed(db: SupabaseClient, job: Job, error: string, fatal: boolean): Promise<void> {
  const attempts = job.attempts; // already incremented by claim
  const dead = fatal || attempts >= job.max_attempts;
  const backoffSec = Math.min(300, 2 ** Math.max(0, attempts - 1) * 5);
  await db.from("job_queue").update({
    status: dead ? "dead" : "queued",
    last_error: error.slice(0, 1000),
    run_at: dead ? new Date().toISOString() : new Date(Date.now() + backoffSec * 1000).toISOString(),
    locked_at: null, locked_by: null,
    updated_at: new Date().toISOString(),
  }).eq("id", job.id);
  logger.warn("job failed", { type: job.type, attempts, dead }); // no PII
}
