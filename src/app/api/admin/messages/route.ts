import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { json, unauthorized, forbidden } from "@/lib/http";
import { whatsappProvider } from "@/lib/providers";
import { TEMPLATES } from "@/lib/messaging/templates";

// Message center: templates + status, logs, budget, pause switch, test send.
export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "messages:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const rid = auth.principal.restaurant_id;

  const [{ data: logs }, { data: restaurant }] = await Promise.all([
    db.from("message_log").select("*").eq("restaurant_id", rid).order("created_at", { ascending: false }).limit(200),
    db.from("restaurants").select("config").eq("id", rid).maybeSingle(),
  ]);
  const cfg = (restaurant?.config ?? {}) as Record<string, unknown>;
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const { count: monthSpent } = await db
    .from("message_log")
    .select("id", { count: "exact", head: true })
    .eq("restaurant_id", rid)
    .eq("category", "marketing")
    .gte("created_at", monthStart.toISOString());

  return json({
    templates: TEMPLATES,
    logs: logs ?? [],
    config: cfg,
    sendingPaused: Boolean(cfg.sending_paused),
    monthSpent: monthSpent ?? 0,
  });
}

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "messages:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  const body = (await req.json().catch(() => ({}))) as {
    action?: "test" | "toggle_pause";
    to?: string;
    template_key?: string;
    paused?: boolean;
  };

  if (body.action === "toggle_pause") {
    const { data: cur } = await db.from("restaurants").select("config").eq("id", staff.restaurant_id).maybeSingle();
    const cfg = { ...((cur?.config ?? {}) as Record<string, unknown>), sending_paused: Boolean(body.paused) };
    await db.from("restaurants").update({ config: cfg, updated_at: new Date().toISOString() }).eq("id", staff.restaurant_id);
    await db.from("audit_log").insert({
      restaurant_id: staff.restaurant_id,
      actor: staff.id,
      action: body.paused ? "messages.pause" : "messages.resume",
      entity: "restaurants",
      entity_id: staff.restaurant_id,
      diff: { sending_paused: Boolean(body.paused) },
    });
    return json({ ok: true, sendingPaused: Boolean(body.paused) });
  }

  if (!body.to) return json({ error: "to_required" }, 400);
  const t = TEMPLATES.find((x) => x.key === body.template_key) ?? TEMPLATES[0]!;
  const params = t.variables.map((_v, i) => `sample${i + 1}`);
  const r = await whatsappProvider().sendTemplate({ to: body.to, template_key: t.key, language: "en", category: t.category, params });
  await db.from("message_log").insert({
    restaurant_id: staff.restaurant_id,
    provider: whatsappProvider().name,
    template_key: t.key,
    category: t.category,
    status: r.ok ? "sent" : "failed",
    error: r.error ?? null,
    provider_message_id: r.provider_message_id ?? null,
    created_at: new Date().toISOString(),
  });
  return json({ ok: r.ok });
}
