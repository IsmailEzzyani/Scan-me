import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, unauthorized, serverError } from "@/lib/http";

// Realtime board backup: list open orders for staff. (spec section 10 + 13)
export async function GET(req: Request) {
  const db = adminClient();
  const staff = await requireStaff(req, db, "staff");
  if (!staff) return unauthorized();
  try {
    const { data } = await db
      .from("orders")
      .select("id,number,status,subtotal,notes,has_allergy,needs_attention,submitted_at,acknowledged_at,table_id,tables(number),order_items(*)")
      .eq("restaurant_id", staff.restaurant_id)
      .order("submitted_at", { ascending: false })
      .limit(200);
    return json({ orders: data ?? [] });
  } catch {
    return serverError();
  }
}
