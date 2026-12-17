import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, notFound, unauthorized, forbidden } from "@/lib/http";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "orders:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const { id } = await params;
  const { data: order } = await db
    .from("orders")
    .select("*,tables(number),order_items(*)")
    .eq("id", id)
    .eq("restaurant_id", auth.principal.restaurant_id)
    .maybeSingle();

  if (!order) return notFound("not_found");
  return json({ order });
}
