import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { ConfigSchema } from "@/lib/domain/config";
import { json, badRequest, unauthorized, zodError } from "@/lib/http";

// Admin settings: all section-2 values editable. (spec section 13 + 14)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { data } = await db.from("restaurants").select("*").eq("id", staff.restaurant_id).maybeSingle();
  return json({ restaurant: data });
}

export async function PUT(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  let body: { config?: unknown; name?: string; timezone?: string; currency?: string; google_place_id?: string; branding?: unknown; privacy_policy?: unknown; terms?: unknown };
  try { body = await req.json(); } catch { return badRequest("invalid_json"); }

  const { data: current } = await db.from("restaurants").select("config").eq("id", staff.restaurant_id).maybeSingle();
  const mergedConfig = { ...(current?.config ?? {}), ...((body.config ?? {}) as Record<string, unknown>) };
  const parsed = ConfigSchema.safeParse(mergedConfig);
  if (!parsed.success) return zodError(parsed.error);

  const patch: Record<string, unknown> = { config: parsed.data, updated_at: new Date().toISOString() };
  if (body.name) patch.name = body.name;
  if (body.timezone) patch.timezone = body.timezone;
  if (body.currency) patch.currency = body.currency;
  if (body.google_place_id !== undefined) patch.google_place_id = body.google_place_id;
  if (body.branding !== undefined) patch.branding = body.branding;
  if (body.privacy_policy !== undefined) patch.privacy_policy = body.privacy_policy;
  if (body.terms !== undefined) patch.terms = body.terms;

  const { data } = await db.from("restaurants").update(patch).eq("id", staff.restaurant_id).select("*").maybeSingle();
  await db.from("audit_log").insert({ restaurant_id: staff.restaurant_id, actor: staff.id, action: "settings.update", entity: "restaurants", entity_id: staff.restaurant_id, diff: patch });
  return json({ restaurant: data });
}

const _ = z;
void _;
