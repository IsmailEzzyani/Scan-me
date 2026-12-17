import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { generateVoucherCode } from "@/lib/domain/codes";
import { runExpireVouchers } from "@/jobs/expireVouchers";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

// Vouchers overview + search + manual issue + void + extend + bulk expire.
export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "vouchers:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const url = new URL(req.url);
  const q = url.searchParams.get("code");
  const status = url.searchParams.get("status");

  let query = db
    .from("vouchers")
    .select("*")
    .eq("restaurant_id", auth.principal.restaurant_id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (q) query = query.ilike("code", `%${q.toUpperCase()}%`);
  if (status && status !== "all") query = query.eq("status", status);

  const { data } = await query;
  return json({ vouchers: data ?? [] });
}

const PostBody = z.object({
  action: z.enum(["issue", "bulk_expire"]).default("issue"),
  customerId: z.string().uuid().optional(),
  benefitType: z.enum(["free_item", "percent", "fixed"]).optional(),
  benefitValue: z.number().int().min(0).optional(),
  validDays: z.number().int().min(1).max(365).default(15),
  reason: z.string().max(500).optional(),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "vouchers:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof PostBody>;
  try {
    body = PostBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  if (body.action === "bulk_expire") {
    const result = await runExpireVouchers(new Date());
    return json({ ok: true, ...result });
  }

  if (!body.customerId) return badRequest("customer_required");
  const now = new Date();
  const expires = new Date(now.getTime() + body.validDays * 86_400_000);
  const code = await generateVoucherCode("winback", async (candidate) => {
    const { data } = await db.from("vouchers").select("id").eq("code", candidate).maybeSingle();
    return !!data;
  });

  const { data: voucher, error } = await db
    .from("vouchers")
    .insert({
      restaurant_id: staff.restaurant_id,
      customer_id: body.customerId,
      type: "winback",
      benefit_type: body.benefitType ?? "percent",
      benefit_value: body.benefitValue ?? 15,
      code,
      status: "active",
      valid_from: now.toISOString(),
      expires_at: expires.toISOString(),
      rules: { applies_to: "all" },
      source_ref: "manual_comp",
    })
    .select("*")
    .maybeSingle();
  if (error) return badRequest(error.message);

  await db.from("audit_log").insert({
    restaurant_id: staff.restaurant_id,
    actor: staff.id,
    action: "voucher.issue_manual",
    entity: "vouchers",
    entity_id: voucher?.id ?? null,
    diff: { reason: body.reason ?? "manual comp", code },
  });

  return json({ ok: true, voucher });
}

export async function PATCH(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "vouchers:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  const { id, action, reason, extendDays } = (await req.json().catch(() => ({}))) as {
    id?: string;
    action?: "void" | "extend";
    reason?: string;
    extendDays?: number;
  };
  if (!id) return badRequest("id_required");

  const { data: v } = await db.from("vouchers").select("status,expires_at").eq("id", id).maybeSingle();
  if (!v) return badRequest("not_found");

  if (action === "extend") {
    const days = Math.max(1, Math.min(365, Number(extendDays ?? 7)));
    const nextExp = new Date(Math.max(Date.now(), new Date(v.expires_at).getTime()) + days * 86_400_000).toISOString();
    await db.from("vouchers").update({ expires_at: nextExp, updated_at: new Date().toISOString() }).eq("id", id).eq("restaurant_id", staff.restaurant_id);
    await db.from("audit_log").insert({
      restaurant_id: staff.restaurant_id,
      actor: staff.id,
      action: "voucher.extend",
      entity: "vouchers",
      entity_id: id,
      diff: { extend_days: days, expires_at: nextExp },
    });
    return json({ ok: true });
  }

  if (v.status === "redeemed") return badRequest("cannot_void_redeemed");
  await db.from("vouchers").update({ status: "void", updated_at: new Date().toISOString() }).eq("id", id).eq("restaurant_id", staff.restaurant_id);
  await db.from("audit_log").insert({
    restaurant_id: staff.restaurant_id,
    actor: staff.id,
    action: "voucher.void",
    entity: "vouchers",
    entity_id: id,
    diff: { reason: reason ?? null },
  });
  return json({ ok: true });
}
