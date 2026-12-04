import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { json, unauthorized } from "@/lib/http";
import { anonymizeCustomer } from "@/jobs/dataRetentionCleanup";

// Customers: search, view, export CSV (marketing-consented only), delete on request. (spec section 13)
export async function GET(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const url = new URL(req.url);
  const q = url.searchParams.get("q");
  const format = url.searchParams.get("format");
  const marketingOnly = url.searchParams.get("marketingOnly") === "1";

  let query = db.from("customers").select("*").eq("restaurant_id", staff.restaurant_id).is("deleted_at", null).order("created_at", { ascending: false }).limit(500);
  if (q) query = db.from("customers").select("*").eq("restaurant_id", staff.restaurant_id).is("deleted_at", null).or(`name.ilike.%${q}%,email.ilike.%${q}%,phone_e164.ilike.%${q}%`);
  const { data } = await query;
  let rows = data ?? [];

  if (marketingOnly) {
    const { data: consents } = await db.from("consents").select("customer_id").eq("purpose", "marketing").is("revoked_at", null).not("granted_at", "is", null);
    const okIds = new Set((consents ?? []).map((c) => c.customer_id));
    rows = rows.filter((r) => okIds.has(r.id));
  }

  if (format === "csv") {
    const header = "name,phone_e164,email,locale,referral_code";
    const csv = [header, ...rows.map((r) => [csvSafe(r.name), csvSafe(r.phone_e164), csvSafe(r.email), csvSafe(r.locale), csvSafe(r.referral_code)].join(","))].join("\n");
    return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": "attachment; filename=customers.csv" } });
  }
  return json({ customers: rows });
}

// delete on request (anonymize)
export async function DELETE(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return json({ error: "id_required" }, 400);
  await anonymizeCustomer(db, id);
  await db.from("audit_log").insert({ restaurant_id: staff.restaurant_id, actor: staff.id, action: "customer.delete", entity: "customers", entity_id: id, diff: {} });
  return json({ ok: true });
}

function csvSafe(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
