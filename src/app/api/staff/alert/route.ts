import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { emitAlert } from "@/lib/alerts";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

const Body = z.object({
  type: z.enum(["call_manager", "flag_issue", "report_problem"]),
  reason: z.string().min(1).max(500),
  orderId: z.string().uuid().optional(),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "orders:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  if (body.orderId) {
    await db
      .from("orders")
      .update({ needs_attention: true, flagged_issue: body.reason, updated_at: new Date().toISOString() })
      .eq("id", body.orderId)
      .eq("restaurant_id", staff.restaurant_id);
  }

  await emitAlert(db, staff.restaurant_id, "escalation", {
    source: body.type,
    staff_id: staff.id,
    staff_name: staff.name,
    reason: body.reason,
    order_id: body.orderId ?? null,
  });

  await db.from("audit_log").insert({
    restaurant_id: staff.restaurant_id,
    actor: staff.id,
    action: `staff.${body.type}`,
    entity: body.orderId ? "orders" : "restaurants",
    entity_id: body.orderId ?? staff.restaurant_id,
    diff: { reason: body.reason },
  });

  return json({ ok: true });
}
