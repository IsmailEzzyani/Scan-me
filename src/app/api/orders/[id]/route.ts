import { adminClient } from "@/lib/db/supabase";
import { json, notFound, serverError } from "@/lib/http";

// Public-safe order status (no PII). Used by order page; realtime also available via Supabase Realtime. (spec section 5.6 + 10)
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const db = adminClient();
    const { data: order } = await db.from("orders").select("id,number,status,needs_attention,acknowledged_at,subtotal").eq("id", id).maybeSingle();
    if (!order) return notFound();
    const { data: notifs } = await db.from("order_notifications").select("status").eq("order_id", id);
    const deliveredOrBoardAck = order.acknowledged_at != null || (notifs ?? []).some((n) => n.status === "delivered" || n.status === "acknowledged") || order.status === "acknowledged";
    return json({ order, deliveredOrBoardAck });
  } catch {
    return serverError();
  }
}
