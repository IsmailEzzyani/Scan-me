import { z } from "zod";
import { randomBytes } from "node:crypto";
import { adminClient } from "@/lib/db/supabase";
import { hashPin, requirePermission } from "@/lib/staff/auth";
import { STAFF_ROLES } from "@/lib/staff/permissions";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "staff:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const { data } = await db
    .from("staff_users")
    .select("id,name,role,active,created_at,updated_at")
    .eq("restaurant_id", auth.principal.restaurant_id)
    .order("created_at");

  return json({ staff: data ?? [] });
}

const CreateBody = z.object({
  name: z.string().min(1).max(80),
  role: z.enum(STAFF_ROLES),
  pin: z.string().min(4).max(12),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "staff:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const actor = auth.principal;

  let body: z.infer<typeof CreateBody>;
  try {
    body = CreateBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  if (body.role === "owner" && actor.role !== "owner") return forbidden("owner_required");

  const salt = randomBytes(8).toString("hex");
  const { data, error } = await db
    .from("staff_users")
    .insert({
      restaurant_id: actor.restaurant_id,
      name: body.name.trim(),
      role: body.role,
      pin_salt: salt,
      pin_hash: hashPin(body.pin, salt),
      active: true,
    })
    .select("id,name,role,active,created_at")
    .maybeSingle();

  if (error) return badRequest(error.message);

  await db.from("audit_log").insert({
    restaurant_id: actor.restaurant_id,
    actor: actor.id,
    action: "staff.create",
    entity: "staff_users",
    entity_id: data?.id ?? null,
    diff: { name: body.name.trim(), role: body.role },
  });

  return json({ ok: true, member: data });
}

const PatchBody = z.object({
  id: z.string().uuid(),
  role: z.enum(STAFF_ROLES).optional(),
  pin: z.string().min(4).max(12).optional(),
  active: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "staff:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const actor = auth.principal;

  let body: z.infer<typeof PatchBody>;
  try {
    body = PatchBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  if (body.role === "owner" && actor.role !== "owner") return forbidden("owner_required");

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.role !== undefined) patch.role = body.role;
  if (body.active !== undefined) patch.active = body.active;
  if (body.pin) {
    const salt = randomBytes(8).toString("hex");
    patch.pin_salt = salt;
    patch.pin_hash = hashPin(body.pin, salt);
  }

  await db.from("staff_users").update(patch).eq("id", body.id).eq("restaurant_id", actor.restaurant_id);
  await db.from("audit_log").insert({
    restaurant_id: actor.restaurant_id,
    actor: actor.id,
    action: "staff.update",
    entity: "staff_users",
    entity_id: body.id,
    diff: { role: body.role, active: body.active, pin_reset: Boolean(body.pin) },
  });

  return json({ ok: true });
}
