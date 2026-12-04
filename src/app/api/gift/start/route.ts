import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { validateSession } from "@/lib/session";
import { startOtp } from "@/lib/gift/otp";
import { json, badRequest, zodError, serverError, tooMany } from "@/lib/http";
import { hashIp } from "@/lib/providers/ratelimit";
import { env } from "@/lib/env";

const Body = z.object({
  sessionId: z.string().min(1),
  phone: z.string().min(3),
  defaultCountry: z.string().length(2).optional(),
  channel: z.enum(["whatsapp", "sms"]).optional(),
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
    if (!session) return badRequest("no_session");
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
    const result = await startOtp(db, {
      restaurantId: session.restaurantId,
      phoneRaw: body.phone,
      defaultCountry: body.defaultCountry,
      channel: body.channel,
      sessionId: body.sessionId,
      ipHash: hashIp(ip, env().IP_HASH_SALT),
    });
    if (!result.ok) {
      if (result.error === "rate_limited") return tooMany();
      if (result.error === "cooldown") return json({ error: "cooldown", cooldownSeconds: result.cooldownSeconds }, 429);
      return badRequest(result.error ?? "otp_failed");
    }
    return json({ ok: true, cooldownSeconds: result.cooldownSeconds });
  } catch {
    return serverError();
  }
}
