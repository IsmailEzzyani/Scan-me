import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, unauthorized } from "@/lib/http";

// Analytics dashboards (no PII). Funnel + retention + message stats + language split. (spec section 17)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const rid = staff.restaurant_id;
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();

  const { data: events } = await db.from("events").select("name").eq("restaurant_id", rid).gte("created_at", since);
  const counts: Record<string, number> = {};
  for (const e of events ?? []) counts[e.name] = (counts[e.name] ?? 0) + 1;

  const FUNNEL = ["scan", "gift_yes", "gift_later", "form_started", "form_completed", "otp_sent", "otp_verified", "gift_issued", "chat_started", "order_submitted", "order_acknowledged", "feedback_submitted", "google_clicked"];
  const funnel = FUNNEL.map((name) => ({ name, count: counts[name] ?? 0 }));

  // message delivered/read per template
  const { data: logs } = await db.from("message_log").select("template_key,status,category").eq("restaurant_id", rid).gte("created_at", since);
  const perTemplate: Record<string, { sent: number; delivered: number; read: number; failed: number }> = {};
  for (const l of logs ?? []) {
    const k = l.template_key || "unknown";
    perTemplate[k] = perTemplate[k] ?? { sent: 0, delivered: 0, read: 0, failed: 0 };
    if (l.status === "sent") perTemplate[k]!.sent++;
    else if (l.status === "delivered") perTemplate[k]!.delivered++;
    else if (l.status === "read") perTemplate[k]!.read++;
    else if (l.status === "failed") perTemplate[k]!.failed++;
  }

  // language split
  const { data: customers } = await db.from("customers").select("locale").eq("restaurant_id", rid).is("deleted_at", null);
  const langSplit: Record<string, number> = {};
  for (const c of customers ?? []) langSplit[c.locale] = (langSplit[c.locale] ?? 0) + 1;

  // voucher redemption
  const { count: redeemed } = await db.from("vouchers").select("id", { count: "exact", head: true }).eq("restaurant_id", rid).eq("status", "redeemed").gte("redeemed_at", since);

  return json({
    funnel,
    perTemplate,
    langSplit,
    vouchersRedeemed30d: redeemed ?? 0,
    // budget bar
    monthlyMarketingThisMonth: await marketingThisMonth(db, rid),
  });
}

async function marketingThisMonth(db: ReturnType<typeof adminClient>, rid: string): Promise<number> {
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  const { count } = await db.from("message_log").select("id", { count: "exact", head: true }).eq("restaurant_id", rid).eq("category", "marketing").gte("created_at", start.toISOString());
  return count ?? 0;
}
