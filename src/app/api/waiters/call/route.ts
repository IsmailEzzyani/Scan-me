import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { validateSession } from "@/lib/session";
import { emitAlert } from "@/lib/alerts";
import { json, badRequest, forbidden, zodError } from "@/lib/http";

const Body = z.object({
  sessionId: z.string().min(1),
  reason: z.string().max(300).optional(),
});

export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  const db = adminClient();
  const session = await validateSession(db, body.sessionId);
  if (!session) return forbidden("no_active_session");

  await emitAlert(db, session.restaurantId, "escalation", {
    source: "guest_call_waiter",
    table_number: session.tableNumber,
    reason: body.reason ?? "Guest requested waiter",
  });
  await db.from("events").insert({
    restaurant_id: session.restaurantId,
    name: "waiter_called",
    properties: { table_number: session.tableNumber },
    created_at: new Date().toISOString(),
  });

  return json({ ok: true });
}
