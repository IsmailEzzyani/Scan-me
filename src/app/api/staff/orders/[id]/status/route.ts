import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, badRequest, unauthorized, serverError, zodError } from "@/lib/http";

const Body = z.object({ status: z.enum(["acknowledged", "preparing", "served", "cancelled"]) });

// Mark order acknowledged/preparing/served/cancelled. (spec section 10 + 13)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const db = adminClient();
  const staff = await requireStaff(req, db, "staff");
  if (!staff) return unauthorized();
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }
  const { id } = await params;
  try {
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: body.status, updated_at: now };
    if (body.status === "acknowledged") {
      patch.acknowledged_at = now;
      patch.needs_attention = false;
    }
    const { data: order } = await db.from("orders").update(patch).eq("id", id).eq("restaurant_id", staff.restaurant_id).select("id,number,restaurant_id,status").maybeSingle();
    if (!order) return badRequest("not_found");
    if (body.status === "acknowledged") {
      await db.from("order_notifications").update({ status: "acknowledged", acknowledged_at: now }).eq("order_id", id);
      await db.from("events").insert({ restaurant_id: order.restaurant_id, name: "order_acknowledged", properties: {}, created_at: now });
    }
    await db.from("audit_log").insert({ restaurant_id: order.restaurant_id, actor: staff.id, action: "order.status", entity: "orders", entity_id: id, diff: { status: body.status } });
    return json({ ok: true, order });
  } catch {
    return serverError();
  }
}
