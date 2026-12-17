import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { redeemVoucher } from "@/lib/vouchers/redeem";
import { json, badRequest, unauthorized, forbidden, serverError, zodError } from "@/lib/http";
import { resolveConfig } from "@/lib/domain/config";
import { emitAlert } from "@/lib/alerts";

const Body = z.object({
  code: z.string().min(1).max(64),
  billTotalMinor: z.number().int().min(0).optional(),
  billRef: z.string().max(100).optional(),
  sessionId: z.string().uuid().optional(),
});

// Staff-only redemption.
export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "vouchers:redeem");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const staff = auth.principal;

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }
  try {
    const { data: restaurant } = await db.from("restaurants").select("config").eq("id", staff.restaurant_id).maybeSingle();
    const cfg = resolveConfig(restaurant?.config);
    const result = await redeemVoucher(db, {
      restaurantId: staff.restaurant_id,
      code: body.code,
      redeemedBy: staff.id,
      billTotalMinor: body.billTotalMinor ?? null,
      billRef: body.billRef ?? null,
      sessionId: body.sessionId ?? null,
      oneVoucherPerBill: cfg.one_voucher_per_bill,
    });
    if (!result.ok) {
      await emitAlert(db, staff.restaurant_id, "redemption_failure_spike", { error: result.error, staff_id: staff.id });
      return json({ ok: false, error: result.error, message_key: result.message_key }, 400);
    }
    return json({ ok: true, voucher: result.voucher });
  } catch {
    return serverError();
  }
}

// Preview a code without redeeming: screen shows customer first name, offer, validity, rules.
export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "vouchers:redeem");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const code = new URL(req.url).searchParams.get("code") ?? "";
  if (!code) return badRequest("code_required");
  try {
    const { data: voucher } = await db.from("vouchers").select("*,customers(name)").eq("code", code.toUpperCase()).maybeSingle();
    if (!voucher) return json({ ok: false, error: "not_found", message_key: "voucher.not_found" }, 404);
    const firstName = String(((voucher as { customers?: { name?: string } }).customers?.name ?? "").split(/\s+/)[0] ?? "");
    return json({
      ok: true,
      preview: {
        customer_first_name: firstName,
        offer: voucher.type,
        benefit_type: voucher.benefit_type,
        benefit_value: voucher.benefit_value,
        valid_from: voucher.valid_from,
        expires_at: voucher.expires_at,
        status: voucher.status,
        rules: voucher.rules,
      },
    });
  } catch {
    return serverError();
  }
}
