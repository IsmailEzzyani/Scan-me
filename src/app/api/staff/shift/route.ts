import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "shift:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  const since = new Date(Date.now() - 12 * 3600_000).toISOString();
  const { data: orders } = await db
    .from("orders")
    .select("id,submitted_at,acknowledged_at,assigned_to")
    .eq("restaurant_id", staff.restaurant_id)
    .gte("submitted_at", since);

  const myOrders = (orders ?? []).filter((o) => o.assigned_to === staff.id);
  const ackDurations = myOrders
    .filter((o) => o.acknowledged_at)
    .map((o) => (new Date(o.acknowledged_at!).getTime() - new Date(o.submitted_at).getTime()) / 1000);
  const avgAckSeconds = ackDurations.length > 0
    ? Math.round(ackDurations.reduce((a, b) => a + b, 0) / ackDurations.length)
    : null;

  const { count: redeemedCount } = await db
    .from("vouchers")
    .select("id", { count: "exact", head: true })
    .eq("restaurant_id", staff.restaurant_id)
    .eq("redeemed_by", staff.id)
    .gte("redeemed_at", since);

  const { data: notes } = await db
    .from("shift_notes")
    .select("*")
    .eq("restaurant_id", staff.restaurant_id)
    .order("created_at", { ascending: false })
    .limit(20);

  return json({
    stats: {
      ordersHandled: myOrders.length,
      vouchersRedeemed: redeemedCount ?? 0,
      avgAckSeconds,
    },
    notes: notes ?? [],
  });
}

const NoteBody = z.object({ note: z.string().min(1).max(1000) });

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "shift:note");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof NoteBody>;
  try {
    body = NoteBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  const { data } = await db
    .from("shift_notes")
    .insert({
      restaurant_id: staff.restaurant_id,
      staff_id: staff.id,
      staff_name: staff.name,
      note: body.note.trim(),
    })
    .select("*")
    .maybeSingle();

  return json({ ok: true, note: data });
}
