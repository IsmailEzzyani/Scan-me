import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, unauthorized } from "@/lib/http";

// Feedback inbox: private messages, ratings, Google click stats. (spec section 13)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "staff"); if (!staff) return unauthorized();
  const { data } = await db.from("feedback").select("*").eq("restaurant_id", staff.restaurant_id).order("created_at", { ascending: false }).limit(200);
  const list = data ?? [];
  const googleClicks = list.filter((f) => f.google_clicked).length;
  const lowRating = list.filter((f) => f.rating <= 2).length;
  return json({ feedback: list, stats: { total: list.length, google_clicked: googleClicks, low_rating: lowRating } });
}
