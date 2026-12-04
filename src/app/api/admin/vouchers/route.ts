import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, badRequest, unauthorized } from "@/lib/http";

// Vouchers overview + search by code + void with reason. (spec section 13)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const q = new URL(req.url).searchParams.get("code");
  let query = db.from("vouchers").select("*").eq("restaurant_id", staff.restaurant_id).order("created_at", { ascending: false }).limit(200);
  if (q) query = db.from("vouchers").select("*").eq("restaurant_id", staff.restaurant_id).ilike("code", `%${q.toUpperCase()}%`);
  const { data } = await query;
  return json({ vouchers: data ?? [] });
}

export async function PATCH(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { id, reason } = (await req.json().catch(() => ({}))) as { id?: string; reason?: string };
  if (!id) return badRequest("id_required");
  const { data: v } = await db.from("vouchers").select("status").eq("id", id).maybeSingle();
  if (v?.status === "redeemed") return badRequest("cannot_void_redeemed");
  await db.from("vouchers").update({ status: "void", updated_at: new Date().toISOString() }).eq("id", id).eq("restaurant_id", staff.restaurant_id);
  await db.from("audit_log").insert({ restaurant_id: staff.restaurant_id, actor: staff.id, action: "voucher.void", entity: "vouchers", entity_id: id, diff: { reason: reason ?? null } });
  return json({ ok: true });
}
