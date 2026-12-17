import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { signTableToken } from "@/lib/domain/tableToken";
import { env } from "@/lib/env";
import { json, badRequest, unauthorized, forbidden, serverError, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "tables:read");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  const { data: restaurant } = await db.from("restaurants").select("slug,name").eq("id", staff.restaurant_id).maybeSingle();
  const { data: tables } = await db
    .from("tables")
    .select("*")
    .eq("restaurant_id", staff.restaurant_id)
    .eq("active", true)
    .order("number");
  const { data: openSessions } = await db
    .from("table_sessions")
    .select("*")
    .eq("restaurant_id", staff.restaurant_id)
    .is("closed_at", null);
  const { data: openOrders } = await db
    .from("orders")
    .select("id,table_id,number,status,subtotal,submitted_at")
    .eq("restaurant_id", staff.restaurant_id)
    .in("status", ["received", "acknowledged", "preparing", "served"]);

  const slug = (restaurant as { slug?: string } | null)?.slug ?? "casa";
  const secret = env().TABLE_TOKEN_SECRET;
  const appUrl = env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

  const enriched = (tables ?? []).map((t) => {
    const sess = (openSessions ?? []).find((s) => s.table_id === t.id) ?? null;
    const tOrders = (openOrders ?? []).filter((o) => o.table_id === t.id);
    const hasServed = tOrders.some((o) => o.status === "served");
    const state = tOrders.length > 0 ? (hasServed ? "bill_pending" : "order_open") : sess ? "seated" : "free";
    const token = signTableToken(
      { restaurant_id: staff.restaurant_id, table_id: t.id, token_version: t.token_version, issued_at: Date.now() },
      secret,
    );
    return {
      ...t,
      state,
      open_session: sess,
      open_orders: tOrders,
      qr_url: `${appUrl}/r/${slug}/t/${encodeURIComponent(token)}`,
    };
  });

  return json({ tables: enriched });
}

const ActionBody = z.object({
  tableId: z.string().uuid(),
  action: z.enum(["open", "close"]),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "tables:session");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof ActionBody>;
  try {
    body = ActionBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  try {
    const now = new Date().toISOString();
    if (body.action === "open") {
      const { data: existing } = await db
        .from("table_sessions")
        .select("*")
        .eq("table_id", body.tableId)
        .is("closed_at", null)
        .maybeSingle();
      if (existing) return json({ ok: true, session: existing });
      const { data: created, error } = await db
        .from("table_sessions")
        .insert({ restaurant_id: staff.restaurant_id, table_id: body.tableId, opened_by: staff.id, opened_at: now })
        .select("*")
        .maybeSingle();
      if (error) return serverError(error.message);
      await db.from("audit_log").insert({
        restaurant_id: staff.restaurant_id,
        actor: staff.id,
        action: "table_session.open",
        entity: "table_sessions",
        entity_id: created?.id ?? null,
        diff: { table_id: body.tableId },
      });
      return json({ ok: true, session: created });
    } else {
      const { data: closed } = await db
        .from("table_sessions")
        .update({ closed_at: now })
        .eq("table_id", body.tableId)
        .eq("restaurant_id", staff.restaurant_id)
        .is("closed_at", null)
        .select("*")
        .maybeSingle();
      await db.from("audit_log").insert({
        restaurant_id: staff.restaurant_id,
        actor: staff.id,
        action: "table_session.close",
        entity: "table_sessions",
        entity_id: closed?.id ?? null,
        diff: { table_id: body.tableId },
      });
      return json({ ok: true, session: closed });
    }
  } catch {
    return serverError();
  }
}
