// POST /api/chat — server-side only, streaming responses, rate limited. Classic menu works if AI down. (spec section 12 + 16)

import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { validateSession } from "@/lib/session";
import { runChat } from "@/lib/ai/chat";
import { pickLocale } from "@/lib/domain/locale";
import { badRequest, zodError, forbidden, tooMany, serverError } from "@/lib/http";
import { rateLimiter } from "@/lib/providers";
import { analytics } from "@/lib/providers";

const Body = z.object({
  sessionId: z.string().min(1),
  message: z.string().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() })).max(100).default([]),
  confirmed: z.boolean().optional(), // explicit guest confirmation for submit_order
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
    if (!session) return forbidden("no_active_session");

    // rate limit per session + IP
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
    const rl = rateLimiter();
    const [bySession, byIp] = await Promise.all([rl.limit(`chat:session:${body.sessionId}`, 30, 60), rl.limit(`chat:ip:${ip}`, 60, 60)]);
    if (!bySession.success || !byIp.success) return tooMany("rate_limited");

    void analytics().capture("chat_started", {}, session.customerId ?? undefined);

    const result = await runChat(
      db,
      { sessionId: session.sessionId, restaurantId: session.restaurantId, tableId: session.tableId, tableNumber: session.tableNumber, locale: pickLocale(session.locale, "en"), customerId: session.customerId },
      body.history,
      body.message,
      { confirmed: body.confirmed },
    );

    // Streaming response (SSE). We produce the full result then stream tokens as one chunk for simplicity;
    // real provider streaming can pipe tokens through. Classic menu always available independently.
    const stream = new ReadableStream({
      start(controller) {
        const enc = new TextEncoder();
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "reply", text: result.reply })}\n\n`));
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "cart", cart: result.cart })}\n\n`));
        if (result.orderSubmitted) controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "order_submitted", order: result.orderSubmitted })}\n\n`));
        if (result.limitReached) controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "limit_reached" })}\n\n`));
        if (result.fallback) controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "fallback" })}\n\n`));
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "done" })}\n\n`));
        controller.close();
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } });
  } catch {
    return serverError();
  }
}
