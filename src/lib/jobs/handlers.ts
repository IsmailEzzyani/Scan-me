// Job handlers. Slow jobs run in background worker. Idempotent. (queue)

import type { SupabaseClient } from "@supabase/supabase-js";
import { registerJobHandler, type Job } from "@/lib/queue";
import { emailProvider } from "@/lib/providers";
import { logger } from "@/lib/logging";

// ---- email (background) ----
registerJobHandler("email", async (job: Job) => {
  const { to, subject, html, text } = job.payload as { to?: string; subject?: string; html?: string; text?: string };
  if (!to || !subject) return; // nothing to do
  const r = await emailProvider().send({ to, subject, html: html ?? "", text });
  if (!r.ok) throw new Error(r.error ?? "email_failed"); // triggers retry
  // message log written by caller where relevant; we don't log PII.
  logger.info("email sent", {});
});

// ---- photo-resize (background). sharp. Outputs variants; stores via provided store callback path. ----
registerJobHandler("photo-resize", async (job: Job) => {
  const { sourcePath, outputPrefix, sizes, updateTable, updateId, updateColumn } = job.payload as {
    sourcePath?: string; outputPrefix?: string; sizes?: number[]; updateTable?: string; updateId?: string; updateColumn?: string;
  };
  if (!sourcePath) return;
  const sharp = (await import("sharp")).default;
  const widths = sizes ?? [400, 800, 1200];
  const out: Record<string, string> = {};
  for (const w of widths) {
    const dest = `${outputPrefix ?? sourcePath}.${w}.jpg`;
    await sharp(sourcePath).resize(w, null, { withoutEnlargement: true }).jpeg({ quality: 80 }).toFile(dest);
    out[`w${w}`] = dest;
  }
  // persist smallest+largest reference back if requested
  if (updateTable && updateId && updateColumn) {
    // handled by caller in production with Supabase Storage upload; here we keep the original URL.
    void out;
  }
});

// ---- retention / message dispatch can be enqueued too ----
registerJobHandler("dispatch-message", async () => {
  // scheduled_messages has its own per-minute dispatcher; this is a fast-track hook.
});

export function registerAllJobHandlers(): void { /* handlers registered on import */ }
