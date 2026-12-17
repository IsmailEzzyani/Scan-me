import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { requirePermission } from "@/lib/staff/auth";
import { anonymizeCustomer } from "@/jobs/dataRetentionCleanup";
import { json, badRequest, unauthorized, forbidden, zodError } from "@/lib/http";

export async function GET(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "data_requests:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();

  const { data } = await db
    .from("data_requests")
    .select("*,customers(name,email,phone_e164)")
    .eq("restaurant_id", auth.principal.restaurant_id)
    .order("created_at", { ascending: false })
    .limit(100);

  return json({ requests: data ?? [] });
}

const ResolveBody = z.object({
  id: z.string().uuid(),
  action: z.enum(["complete", "reject"]),
});

export async function POST(req: Request) {
  const db = adminClient();
  const auth = await requirePermission(req, db, "data_requests:manage");
  if (!auth.ok) return auth.status === 401 ? unauthorized() : forbidden();
  const actor = auth.principal;

  let body: z.infer<typeof ResolveBody>;
  try {
    body = ResolveBody.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  const { data: reqRow } = await db
    .from("data_requests")
    .select("*")
    .eq("id", body.id)
    .eq("restaurant_id", actor.restaurant_id)
    .maybeSingle();
  if (!reqRow) return badRequest("not_found");

  if (body.action === "complete" && reqRow.kind === "delete") {
    await anonymizeCustomer(db, reqRow.customer_id);
  }

  await db
    .from("data_requests")
    .update({
      status: body.action === "complete" ? "completed" : "rejected",
      resolved_at: new Date().toISOString(),
      resolved_by: actor.id,
    })
    .eq("id", body.id);

  await db.from("audit_log").insert({
    restaurant_id: actor.restaurant_id,
    actor: actor.id,
    action: `data_request.${body.action}`,
    entity: "data_requests",
    entity_id: body.id,
    diff: { kind: reqRow.kind },
  });

  return json({ ok: true });
}
