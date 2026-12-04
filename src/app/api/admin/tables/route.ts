import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { signTableToken } from "@/lib/domain/tableToken";
import { env } from "@/lib/env";
import { json, badRequest, unauthorized } from "@/lib/http";

// Tables: manage, generate signed QR token, revoke/rotate token_version. (spec section 13 + 16)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { data } = await db.from("tables").select("*").eq("restaurant_id", staff.restaurant_id).order("number");
  return json({ tables: data ?? [] });
}

export async function POST(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { number } = (await req.json().catch(() => ({}))) as { number?: string };
  if (!number) return badRequest("number_required");
  const { data } = await db.from("tables").insert({ restaurant_id: staff.restaurant_id, number, token_version: 1, active: true }).select("*").maybeSingle();
  return json({ table: data });
}

/** Generate a signed QR token + URL for a table. */
export async function PUT(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return badRequest("id_required");
  const { data: table } = await db.from("tables").select("*").eq("id", id).eq("restaurant_id", staff.restaurant_id).maybeSingle();
  if (!table) return badRequest("not_found");
  const { data: restaurant } = await db.from("restaurants").select("slug").eq("id", staff.restaurant_id).maybeSingle();
  const token = signTableToken({ restaurant_id: staff.restaurant_id, table_id: table.id, token_version: table.token_version, issued_at: Date.now() }, env().TABLE_TOKEN_SECRET);
  const url = `${env().NEXT_PUBLIC_APP_URL}/r/${(restaurant as { slug?: string })?.slug}/t/${encodeURIComponent(token)}`;
  return json({ token, url });
}

/** Revoke/rotate token: bump token_version invalidates all previously issued QRs. */
export async function PATCH(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { id, active } = (await req.json().catch(() => ({}))) as { id?: string; active?: boolean };
  if (!id) return badRequest("id_required");
  const { data: table } = await db.from("tables").select("token_version").eq("id", id).maybeSingle();
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (active !== undefined) patch.active = active;
  // rotate
  patch.token_version = ((table as { token_version?: number })?.token_version ?? 1) + 1;
  await db.from("tables").update(patch).eq("id", id).eq("restaurant_id", staff.restaurant_id);
  await db.from("audit_log").insert({ restaurant_id: staff.restaurant_id, actor: staff.id, action: "table.rotate_token", entity: "tables", entity_id: id, diff: {} });
  return json({ ok: true });
}
