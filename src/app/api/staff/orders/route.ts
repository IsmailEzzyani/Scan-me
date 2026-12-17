import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, unauthorized, forbidden, serverError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "orders:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  try {
    const { data } = await db
      .from("orders")
      .select("id,number,status,subtotal,notes,has_allergy,needs_attention,flagged_issue,assigned_to,submitted_at,acknowledged_at,table_id,table_session_id,tables(number),order_items(*)")
      .eq("restaurant_id", staff.restaurant_id)
      .order("submitted_at", { ascending: false })
      .limit(200);
    return json({ orders: data ?? [] });
  } catch {
    return serverError();
  }
}
