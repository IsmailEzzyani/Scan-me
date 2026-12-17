import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "orders:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const status = new URL(req.url).searchParams.get("status");
  let q = db
    .from("orders")
    .select("*,tables(number),order_items(*)")
    .eq("restaurant_id", auth.principal.restaurant_id)
    .order("submitted_at", { ascending: false })
    .limit(200);
  if (status && status !== "all") q = q.eq("status", status);
  const { data } = await q;
  return json({ orders: data ?? [] });
}

const OverrideBody = z.object({
  id: z.string().uuid(),
  status: z.enum(["received", "acknowledged", "preparing", "served", "delivered", "cancelled"]),
  reason: z.string().min(1).max(500),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "orders:override");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof OverrideBody>;
  try {
    body = OverrideBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  const now = new Date().toISOString();
  const { data: prev } = await db.from("orders").select("status").eq("id", body.id).eq("restaurant_id", staff.restaurant_id).maybeSingle();
  if (!prev) return badRequest("not_found");

  const patch: Record<string, unknown> = { status: body.status, updated_at: now };
  if (body.status === "acknowledged") {
    patch.acknowledged_at = now;
    patch.needs_attention = false;
  }

  const { data: updated } = await db.from("orders").update(patch).eq("id", body.id).eq("restaurant_id", staff.restaurant_id).select("*").maybeSingle();
  await db.from("audit_log").insert({
    restaurant_id: staff.restaurant_id,
    actor: staff.id,
    action: "order.override",
    entity: "orders",
    entity_id: body.id,
    diff: { old: prev.status, new: body.status, reason: body.reason },
  });

  return json({ ok: true, order: updated });
}
