import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, unauthorized } from "@/lib/http";
import { whatsappProvider } from "@/lib/providers";
import { TEMPLATES } from "@/lib/messaging/templates";

// Message center: templates + status, logs, budget, test send. (spec section 13)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { data: logs } = await db.from("message_log").select("*").eq("restaurant_id", staff.restaurant_id).order("created_at", { ascending: false }).limit(200);
  const { data: restaurant } = await db.from("restaurants").select("config").eq("id", staff.restaurant_id).maybeSingle();
  return json({ templates: TEMPLATES, logs: logs ?? [], config: restaurant?.config ?? {} });
}

// test send (utility to a staff number; no PII)
export async function POST(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { to, template_key } = (await req.json().catch(() => ({}))) as { to?: string; template_key?: string };
  if (!to) return json({ error: "to_required" }, 400);
  const t = TEMPLATES.find((x) => x.key === template_key) ?? TEMPLATES[0]!;
  const params = t.variables.map((v, i) => `sample${i + 1}`);
  const r = await whatsappProvider().sendTemplate({ to, template_key: t.key, language: "en", category: t.category, params });
  await db.from("message_log").insert({ restaurant_id: staff.restaurant_id, provider: whatsappProvider().name, template_key: t.key, category: t.category, status: r.ok ? "sent" : "failed", error: r.error ?? null, provider_message_id: r.provider_message_id ?? null, created_at: new Date().toISOString() });
  return json({ ok: r.ok });
}
