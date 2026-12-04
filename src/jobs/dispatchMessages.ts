// Job: dispatch-messages (every minute). Idempotent. (spec section 15)
import { adminClient } from "@/lib/db/supabase";
import { buildDispatchDeps, dispatchDueMessages } from "@/lib/messaging/dispatch";

export async function runDispatchMessages(now = new Date()) {
  const db = adminClient();
  return dispatchDueMessages(buildDispatchDeps(db, now));
}
