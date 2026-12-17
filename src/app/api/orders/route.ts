import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { validateSession } from "@/lib/session";
import { createOrder } from "@/lib/orders/createOrder";
import { json, badRequest, zodError, serverError, tooMany, forbidden } from "@/lib/http";
import { rateLimiter } from "@/lib/providers";
import { env } from "@/lib/env";

const Body = z.object({
  sessionId: z.string().min(1),
  lines: z.array(z.object({ item_id: z.string().min(1), quantity: z.number().int().min(1).max(99), notes: z.string().max(500).optional() })).min(1),
  notes: z.string().max(1000).optional(),
  hasAllergy: z.boolean().optional(),
  idempotencyKey: z.string().max(100).optional(),
  // NOTE: any prices/totals sent by client are IGNORED; recomputed server-side. (hard rule 3)
});

export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }
  try {
    const db = adminClient();
    const session = await validateSession(db, body.sessionId);
    if (!session) return forbidden("no_active_session"); // ordering requires active session

    const rl = rateLimiter();
    const ok = await rl.limit(`orders:${body.sessionId}`, 10, 300);
    if (!ok.success) return tooMany();

    const headerIdem = req.headers.get("idempotency-key") ?? undefined;
    const { data: restaurant } = await db.from("restaurants").select("name").eq("id", session.restaurantId).maybeSingle();
    const result = await createOrder(db, {
      restaurantId: session.restaurantId,
      sessionId: session.sessionId,
      tableId: session.tableId,
      customerId: session.customerId,
      tableNumber: session.tableNumber,
      lines: body.lines,
      notes: body.notes ?? null,
      hasAllergy: body.hasAllergy,
      idempotencyKey: body.idempotencyKey ?? headerIdem ?? null,
      customerLocale: session.locale,
      orderDelivery: env().ORDER_DELIVERY,
    });
    void restaurant;
    if (!result.ok) return badRequest(result.error);
    return json(result);
  } catch {
    return serverError();
  }
}
