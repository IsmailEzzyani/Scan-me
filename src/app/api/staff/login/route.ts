import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { loginWithPin, signStaffToken, STAFF_COOKIE_NAME } from "@/lib/staff/auth";
import { json, badRequest, zodError, serverError } from "@/lib/http";
import { rateLimiter } from "@/lib/providers";

const Body = z.object({ name: z.string().min(1), pin: z.string().min(1) });

export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }
  try {
    const rl = rateLimiter();
    const ok = await rl.limit(`staff-login:${body.name}`, 5, 300);
    if (!ok.success) return json({ error: "rate_limited" }, 429);
    const db = adminClient();
    const principal = await loginWithPin(db, body.name, body.pin);
    if (!principal) return json({ error: "invalid_credentials" }, 401);

    const token = signStaffToken(principal);
    await db.from("audit_log").insert({
      restaurant_id: principal.restaurant_id,
      actor: principal.id,
      action: "staff.login",
      entity: "staff_users",
      entity_id: principal.id,
      diff: { role: principal.role },
    });

    const res = json({ token, principal });
    res.cookies.set(STAFF_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 12,
    });
    return res;
  } catch {
    return serverError();
  }
}
