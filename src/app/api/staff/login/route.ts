import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { loginWithPin, signStaffToken } from "@/lib/staff/auth";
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
    const principal = await loginWithPin(adminClient(), body.name, body.pin);
    if (!principal) return json({ error: "invalid_credentials" }, 401);
    return json({ token: signStaffToken(principal), principal });
  } catch {
    return serverError();
  }
}
