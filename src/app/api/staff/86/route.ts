import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "menu:86");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const { data } = await db
    .from("menu_items")
    .select("id,name,kind,price,available,is_available,eighty_sixed_at,category_id")
    .eq("restaurant_id", auth.principal.restaurant_id)
    .order("sort_order");

  return json({ items: data ?? [] });
}

const Body = z.object({
  itemId: z.string().uuid(),
  isAvailable: z.boolean(),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "menu:86");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  const now = new Date().toISOString();
  const { data } = await db
    .from("menu_items")
    .update({
      available: body.isAvailable,
      is_available: body.isAvailable,
      eighty_sixed_at: body.isAvailable ? null : now,
      updated_at: now,
    })
    .eq("id", body.itemId)
    .eq("restaurant_id", staff.restaurant_id)
    .select("id,name,available,is_available,eighty_sixed_at")
    .maybeSingle();

  await db.from("audit_log").insert({
    restaurant_id: staff.restaurant_id,
    actor: staff.id,
    action: body.isAvailable ? "menu.un86" : "menu.86",
    entity: "menu_items",
    entity_id: body.itemId,
    diff: { is_available: body.isAvailable },
  });

  return json({ ok: true, item: data });
}
