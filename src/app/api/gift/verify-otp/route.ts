import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { validateSession } from "@/lib/session";
import { verifyOtpCode } from "@/lib/gift/otp";
import { json, badRequest, zodError, serverError } from "@/lib/http";

const Body = z.object({
  sessionId: z.string().min(1),
  phone: z.string().min(3),
  defaultCountry: z.string().length(2).optional(),
  code: z.string().min(1).max(10),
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
    const result = await verifyOtpCode(db, { restaurantId: session.restaurantId, phoneRaw: body.phone, defaultCountry: body.defaultCountry, code: body.code });
    if (!result.ok) return json({ ok: false, error: result.error }, 400);
    return json({ ok: true, verifiedToken: result.verifiedToken });
  } catch {
    return serverError();
  }
}
