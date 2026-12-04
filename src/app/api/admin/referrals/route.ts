import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { adminApproveReferral } from "@/lib/vouchers/referral";
import { json, unauthorized, badRequest } from "@/lib/http";

// Referral review queue for flagged items. (spec section 7 + 13)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { data } = await db.from("referrals").select("*").eq("restaurant_id", staff.restaurant_id).order("created_at", { ascending: false }).limit(200);
  return json({ referrals: data ?? [] });
}

export async function POST(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { id, action, reason } = (await req.json().catch(() => ({}))) as { id?: string; action?: string; reason?: string };
  if (!id) return badRequest("id_required");
  if (action === "approve") return json(await adminApproveReferral(db, id));
  if (action === "reject") {
    await db.from("referrals").update({ status: "rejected", reject_reason: reason ?? null, updated_at: new Date().toISOString() }).eq("id", id);
    await db.from("audit_log").insert({ restaurant_id: staff.restaurant_id, actor: staff.id, action: "referral.reject", entity: "referrals", entity_id: id, diff: { reason: reason ?? null } });
    return json({ ok: true });
  }
  return badRequest("unknown_action");
}
