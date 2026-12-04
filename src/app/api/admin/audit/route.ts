import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, unauthorized } from "@/lib/http";

// Audit log viewer. (spec section 13)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { data } = await db.from("audit_log").select("*").eq("restaurant_id", staff.restaurant_id).order("created_at", { ascending: false }).limit(200);
  return json({ audit: data ?? [] });
}
