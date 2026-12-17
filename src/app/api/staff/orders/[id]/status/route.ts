import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { canTransitionOrderStatus, normalizeOrderStatus } from "@/lib/domain/orders";
import { json, badRequest, unauthorized, forbidden, serverError, zodError } from "@/lib/http";

const Body = z.object({
  status: z.enum(["received", "acknowledged", "preparing", "served", "delivered", "cancelled"]),
  reason: z.string().max(500).optional(),
});

// Mark order acknowledged/preparing/served/delivered/cancelled with role-checked transitions & audit log.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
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

  const { id } = await params;
  try {
    const { data: current } = await db
      .from("orders")
      .select("id,status,restaurant_id")
      .eq("id", id)
      .eq("restaurant_id", staff.restaurant_id)
      .maybeSingle();
    if (!current) return badRequest("not_found");

    const oldStatus = normalizeOrderStatus(String(current.status));
    if (!canTransitionOrderStatus(staff.role, oldStatus, body.status)) {
      return forbidden("transition_not_allowed");
    }

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: body.status, updated_at: now };
    if (body.status === "acknowledged") {
      patch.acknowledged_at = now;
      patch.needs_attention = false;
      patch.assigned_to = staff.id;
    }

    const { data: order } = await db
      .from("orders")
      .update(patch)
      .eq("id", id)
      .eq("restaurant_id", staff.restaurant_id)
      .select("id,number,restaurant_id,status")
      .maybeSingle();
    if (!order) return badRequest("not_found");

    if (body.status === "acknowledged") {
      await db.from("order_notifications").update({ status: "acknowledged", acknowledged_at: now }).eq("order_id", id);
      await db.from("events").insert({ restaurant_id: order.restaurant_id, name: "order_acknowledged", properties: {}, created_at: now });
    }

    await db.from("audit_log").insert({
      restaurant_id: order.restaurant_id,
      actor: staff.id,
      action: "order.status",
      entity: "orders",
      entity_id: id,
      diff: { old: oldStatus, new: body.status, timestamp: now, reason: body.reason ?? null },
    });

    return json({ ok: true, order });
  } catch {
    return serverError();
  }
}
