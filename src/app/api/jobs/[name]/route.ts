// Protected job trigger. Called by pg_cron/Edge Function/scheduler with JOB_SECRET. Idempotent. (spec section 15 + 18)
import { timingSafeEqual } from "node:crypto";
import { runDispatchMessages } from "@/jobs/dispatchMessages";
import { runOrderEscalation } from "@/jobs/orderEscalation";
import { runExpireVouchers, runActivateScheduledVouchers } from "@/jobs/expireVouchers";
import { runDailyBirthday } from "@/jobs/dailyBirthday";
import { runDataRetentionCleanup } from "@/jobs/dataRetentionCleanup";
import { env } from "@/lib/env";
import { json, unauthorized, notFound, serverError } from "@/lib/http";

const JOBS: Record<string, (now?: Date) => Promise<unknown>> = {
  "queue": async () => {
    await import("@/lib/jobs/handlers");
    const { adminClient } = await import("@/lib/db/supabase");
    const { processJobQueue } = await import("@/lib/queue");
    return processJobQueue(adminClient(), { limit: 25 });
  },
  "dispatch-messages": runDispatchMessages,
  "order-escalation": runOrderEscalation,
  "expire-vouchers": runExpireVouchers,
  "activate-scheduled": runActivateScheduledVouchers,
  "daily-birthday": runDailyBirthday,
  "data-retention-cleanup": runDataRetentionCleanup,
};

export async function POST(req: Request, { params }: { params: Promise<{ name: string }> }) {
  // auth: Bearer JOB_SECRET
  const authz = req.headers.get("authorization") ?? "";
  const token = authz.startsWith("Bearer ") ? authz.slice(7) : "";
  const expected = env().JOB_SECRET;
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (!token || a.length !== b.length || !timingSafeEqual(a, b)) return unauthorized();
  const { name } = await params;
  const job = JOBS[name];
  if (!job) return notFound("unknown_job");
  try {
    const result = await job(new Date());
    return json({ ok: true, job: name, result });
  } catch {
    return serverError();
  }
}
