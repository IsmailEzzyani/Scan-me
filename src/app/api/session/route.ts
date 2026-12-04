import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { getRestaurant } from "@/lib/db/restaurant";
import { createSessionFromToken } from "@/lib/session";
import { pickLocale } from "@/lib/domain/locale";
import { json, badRequest, zodError, serverError } from "@/lib/http";
import { analytics } from "@/lib/providers";
import { hashIp } from "@/lib/providers/ratelimit";
import { env } from "@/lib/env";

const Body = z.object({
  slug: z.string().min(1),
  token: z.string().min(1),
  locale: z.string().optional(),
  fingerprint: z.string().optional(),
});

export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }
  try {
    const restaurant = await getRestaurant(body.slug);
    const locale = pickLocale(body.locale, restaurant.default_locale as never);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
    const session = await createSessionFromToken(adminClient(), body.slug, body.token, locale, body.fingerprint ?? hashIp(ip, env().IP_HASH_SALT));
    if (!session) return badRequest("invalid_or_revoked_token"); // friendly UI shows "Please ask your waiter for help"
    void analytics().capture("scan", { locale }, session.sessionId);
    return json(session);
  } catch {
    return serverError();
  }
}
