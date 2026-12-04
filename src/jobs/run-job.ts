// CLI runner for jobs (tsx). `npm run jobs <name>`. TS-only. (spec: background jobs in TypeScript)
import { runDispatchMessages } from "./dispatchMessages";
import { runOrderEscalation } from "./orderEscalation";
import { runExpireVouchers, runActivateScheduledVouchers } from "./expireVouchers";
import { runDailyBirthday } from "./dailyBirthday";
import { runDataRetentionCleanup } from "./dataRetentionCleanup";

const JOBS: Record<string, (now?: Date) => Promise<unknown>> = {
  "queue": async () => { await import("@/lib/jobs/handlers"); const { adminClient } = await import("@/lib/db/supabase"); const { processJobQueue } = await import("@/lib/queue"); return processJobQueue(adminClient(), { limit: 25 }); },
  "dispatch-messages": runDispatchMessages,
  "order-escalation": runOrderEscalation,
  "expire-vouchers": runExpireVouchers,
  "activate-scheduled": runActivateScheduledVouchers,
  "daily-birthday": runDailyBirthday,
  "data-retention-cleanup": runDataRetentionCleanup,
};

async function main() {
  const name = process.argv[2];
  if (!name || !JOBS[name]) {
    console.error("Usage: npm run jobs <" + Object.keys(JOBS).join("|") + ">");
    process.exit(1);
  }
  const result = await JOBS[name](new Date());
  console.log(JSON.stringify({ job: name, result }));
}

main().catch((e) => {
  console.error(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
  process.exit(1);
});
