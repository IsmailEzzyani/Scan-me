import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "alerts:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const rid = auth.principal.restaurant_id;

  const [{ data: events }, { data: rules }] = await Promise.all([
    db.from("alert_events").select("*").eq("restaurant_id", rid).order("created_at", { ascending: false }).limit(100),
    db.from("alert_rules").select("*").eq("restaurant_id", rid).order("kind"),
  ]);

  return json({ events: events ?? [], rules: rules ?? [] });
}

const AckBody = z.object({
  action: z.enum(["ack", "toggle_rule"]),
  id: z.string().uuid().optional(),
  kind: z.string().optional(),
  enabled: z.boolean().optional(),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "alerts:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof AckBody>;
  try {
    body = AckBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  if (body.action === "ack" && body.id) {
    await db
      .from("alert_events")
      .update({ acked_by: staff.id, acked_at: new Date().toISOString() })
      .eq("id", body.id)
      .eq("restaurant_id", staff.restaurant_id);
    return json({ ok: true });
  }

  if (body.action === "toggle_rule" && body.kind && body.enabled !== undefined) {
    await db
      .from("alert_rules")
      .upsert(
        { restaurant_id: staff.restaurant_id, kind: body.kind, enabled: body.enabled, updated_at: new Date().toISOString() },
        { onConflict: "restaurant_id,kind" },
      );
    return json({ ok: true });
  }

  return badRequest("invalid_action");
}
