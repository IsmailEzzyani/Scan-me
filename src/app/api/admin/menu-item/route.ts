import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, badRequest, unauthorized, serverError, zodError } from "@/lib/http";

const Item = z.object({
  id: z.string().uuid().optional(),
  category_id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string().optional().nullable(),
  price: z.number().int().min(0),
  photo_url: z.string().url().optional().nullable(),
  allergens: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  available: z.boolean().default(true),
  sort_order: z.number().int().default(0),
  kind: z.string().default("food"),
});

// Menu item CRUD. (spec section 13 admin menu)
export async function POST(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  let body: z.infer<typeof Item>;
  try { body = Item.parse(await req.json()); } catch (e) { return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json"); }
  const row = { ...body, restaurant_id: staff.restaurant_id, updated_at: new Date().toISOString() };
  const { data, error } = body.id
    ? await db.from("menu_items").update(row).eq("id", body.id).select("*").maybeSingle()
    : await db.from("menu_items").insert(row).select("*").maybeSingle();
  if (error) return serverError(error.message);
  await db.from("audit_log").insert({ restaurant_id: staff.restaurant_id, actor: staff.id, action: body.id ? "menu.update" : "menu.create", entity: "menu_items", entity_id: data?.id ?? null, diff: row });
  return json({ item: data });
}

export async function DELETE(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return badRequest("id_required");
  await db.from("menu_items").delete().eq("id", id).eq("restaurant_id", staff.restaurant_id);
  await db.from("audit_log").insert({ restaurant_id: staff.restaurant_id, actor: staff.id, action: "menu.delete", entity: "menu_items", entity_id: id, diff: {} });
  return json({ ok: true });
}

// availability toggle + sort order
export async function PATCH(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { id, available, sort_order } = (await req.json().catch(() => ({}))) as { id?: string; available?: boolean; sort_order?: number };
  if (!id) return badRequest("id_required");
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (available !== undefined) patch.available = available;
  if (sort_order !== undefined) patch.sort_order = sort_order;
  await db.from("menu_items").update(patch).eq("id", id).eq("restaurant_id", staff.restaurant_id);
  return json({ ok: true });
}
