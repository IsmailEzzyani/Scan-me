import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, unauthorized, forbidden } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "analytics:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const rid = auth.principal.restaurant_id;

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setUTCHours(0, 0, 0, 0);
  const sevenDaysAgo = new Date(todayStart.getTime() - 6 * 86_400_000);

  const [
    { data: orders7d },
    { count: guestsToday },
    { data: redeemedToday },
    { data: feedbackToday },
    { data: alerts },
    { data: restaurant },
  ] = await Promise.all([
    db.from("orders").select("id,status,subtotal,submitted_at,acknowledged_at,needs_attention").eq("restaurant_id", rid).gte("submitted_at", sevenDaysAgo.toISOString()),
    db.from("customers").select("id", { count: "exact", head: true }).eq("restaurant_id", rid).gte("created_at", todayStart.toISOString()),
    db.from("vouchers").select("id,bill_total").eq("restaurant_id", rid).eq("status", "redeemed").gte("redeemed_at", todayStart.toISOString()),
    db.from("feedback").select("rating,google_clicked").eq("restaurant_id", rid).gte("created_at", todayStart.toISOString()),
    db.from("alert_events").select("*").eq("restaurant_id", rid).is("acked_at", null).order("created_at", { ascending: false }).limit(20),
    db.from("restaurants").select("config").eq("id", rid).maybeSingle(),
  ]);

  const todayIso = todayStart.toISOString();
  const todayOrders = (orders7d ?? []).filter((o) => o.submitted_at >= todayIso);
  const ackDurations = todayOrders
    .filter((o) => o.acknowledged_at)
    .map((o) => (new Date(o.acknowledged_at!).getTime() - new Date(o.submitted_at).getTime()) / 1000);
  const avgAckSeconds = ackDurations.length > 0 ? Math.round(ackDurations.reduce((a, b) => a + b, 0) / ackDurations.length) : null;
  const escalationsOpen = todayOrders.filter((o) => o.needs_attention && o.status !== "delivered" && o.status !== "cancelled").length;
  const voucherValueToday = (redeemedToday ?? []).reduce((s, v) => s + Number(v.bill_total ?? 0), 0);

  const fbList = feedbackToday ?? [];
  const feedbackAvg = fbList.length > 0 ? Number((fbList.reduce((s, f) => s + f.rating, 0) / fbList.length).toFixed(1)) : null;
  const googleClicksToday = fbList.filter((f) => f.google_clicked).length;

  // 7-day order trend
  const trend: Array<{ date: string; orders: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(todayStart.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    trend.push({ date: d, orders: (orders7d ?? []).filter((o) => o.submitted_at.startsWith(d)).length });
  }

  return json({
    kpis: {
      ordersToday: todayOrders.length,
      guestsToday: guestsToday ?? 0,
      vouchersRedeemedToday: (redeemedToday ?? []).length,
      voucherValueToday,
      avgAckSeconds,
      escalationsOpen,
      feedbackAvg,
      googleClicksToday,
    },
    trend,
    alerts: alerts ?? [],
    sendingPaused: Boolean((restaurant?.config as Record<string, unknown> | undefined)?.sending_paused),
  });
}
