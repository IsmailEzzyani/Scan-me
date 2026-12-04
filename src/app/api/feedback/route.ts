import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { json, badRequest, zodError, serverError } from "@/lib/http";
import { whatsappProvider } from "@/lib/providers";
import { env, staffWhatsappNumbers } from "@/lib/env";
import { renderTemplate } from "@/lib/messaging/templates";

const TAGS = ["food", "service", "speed", "ambiance", "value"] as const;

const Body = z.object({
  orderId: z.string().uuid().optional(),
  sessionId: z.string().optional(),
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.enum(TAGS)).max(5).default([]),
  comment: z.string().max(2000).optional(),
  // private to manager is always true for the message; Google link is shown to everyone separately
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
    let restaurantId: string | null = null;
    let tableNumber: string | null = null;
    let customerId: string | null = null;
    if (body.orderId) {
      const { data: order } = await db.from("orders").select("restaurant_id,table_id,customer_id,tables(number)").eq("id", body.orderId).maybeSingle();
      restaurantId = (order as { restaurant_id?: string } | null)?.restaurant_id ?? null;
      customerId = (order as { customer_id?: string | null } | null)?.customer_id ?? null;
      tableNumber = String((order as { tables?: { number?: number } } | null)?.tables?.number ?? "");
    } else if (body.sessionId) {
      const { data: session } = await db.from("sessions").select("restaurant_id,customer_id,tables(number)").eq("id", body.sessionId).maybeSingle();
      restaurantId = (session as { restaurant_id?: string } | null)?.restaurant_id ?? null;
      customerId = (session as { customer_id?: string | null } | null)?.customer_id ?? null;
      tableNumber = String((session as { tables?: { number?: number } } | null)?.tables?.number ?? "");
    }

    const { data: feedback } = await db
      .from("feedback")
      .insert({
        restaurant_id: restaurantId,
        session_id: body.sessionId ?? null,
        order_id: body.orderId ?? null,
        customer_id: customerId,
        rating: body.rating,
        tags: body.tags,
        comment: body.comment ?? null,
        private_to_manager: true, // (a) private message to manager; (b) Google shown separately to ALL
      })
      .select("id")
      .maybeSingle();

    // event (no PII)
    await db.from("events").insert({ restaurant_id: restaurantId, name: "feedback_submitted", properties: { rating: body.rating }, created_at: new Date().toISOString() });

    // Low ratings (1-2): inbox item for manager + optional utility WhatsApp alert (no customer PII)
    if (body.rating <= 2 && restaurantId) {
      const { data: restaurant } = await db.from("restaurants").select("name,config").eq("id", restaurantId).maybeSingle();
      const cfg = (restaurant?.config ?? {}) as Record<string, unknown>;
      const managerNumbers = (cfg.staff_whatsapp_numbers as string[] | undefined) ?? staffWhatsappNumbers();
      const target = managerNumbers[0];
      if (target) {
        // no customer PII; comment is customer-provided feedback text to the manager, not identifying data
        const msg = renderTemplate("manager_low_rating", "en", [String(body.rating), tableNumber ?? "-", (body.comment ?? "").slice(0, 500)]);
        await whatsappProvider().sendTemplate({ to: target, template_key: "manager_low_rating", language: "en", category: "utility", params: [String(body.rating), tableNumber ?? "-", (body.comment ?? "").slice(0, 500)] });
        void msg;
      }
    }

    return json({ ok: true, id: feedback?.id });
  } catch {
    return serverError();
  }
}
