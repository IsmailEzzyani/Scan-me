import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "feedback:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const { data } = await db
    .from("feedback")
    .select("*")
    .eq("restaurant_id", auth.principal.restaurant_id)
    .order("created_at", { ascending: false })
    .limit(200);
  const list = data ?? [];
  const googleClicks = list.filter((f) => f.google_clicked).length;
  const lowRating = list.filter((f) => f.rating <= 2).length;
  return json({ feedback: list, stats: { total: list.length, google_clicked: googleClicks, low_rating: lowRating } });
}

const HandleBody = z.object({
  id: z.string().uuid(),
  managerNote: z.string().max(1000).optional(),
  managerReply: z.string().max(1000).optional(),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "feedback:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof HandleBody>;
  try {
    body = HandleBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  const now = new Date().toISOString();
  await db
    .from("feedback")
    .update({
      handled_at: now,
      handled_by: staff.id,
      manager_note: body.managerNote ?? null,
      manager_reply: body.managerReply ?? null,
      updated_at: now,
    })
    .eq("id", body.id)
    .eq("restaurant_id", staff.restaurant_id);

  await db.from("audit_log").insert({
    restaurant_id: staff.restaurant_id,
    actor: staff.id,
    action: "feedback.handle",
    entity: "feedback",
    entity_id: body.id,
    diff: { has_reply: Boolean(body.managerReply) },
  });

  return json({ ok: true });
}
