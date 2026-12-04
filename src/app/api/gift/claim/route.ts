import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { validateSession } from "@/lib/session";
import { claimCustomer } from "@/lib/gift/claim";
import { json, badRequest, zodError, serverError, tooMany } from "@/lib/http";
import { rateLimiter } from "@/lib/providers";
import { hashIp } from "@/lib/providers/ratelimit";
import { env } from "@/lib/env";
import { pickLocale } from "@/lib/domain/locale";

const Body = z.object({
  sessionId: z.string().min(1),
  verifiedToken: z.string().min(1),
  name: z.string().min(1).max(120),
  phone: z.string().min(3),
  email: z.string().email(),
  defaultCountry: z.string().length(2).optional(),
  birthdayDay: z.number().int().min(1).max(31),
  birthdayMonth: z.number().int().min(1).max(12),
  locale: z.string().optional(),
  acceptTerms: z.boolean(), // required
  marketingConsent: z.boolean().default(false), // optional, unticked
  referralCode: z.string().optional(),
  deviceFingerprint: z.string().optional(),
  policyVersion: z.string().default("1.0"),
});

const POLICY_VERSION = "1.0";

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

    // rate limit claim per phone + session
    const rl = rateLimiter();
    const ok = await rl.limit(`claim:${body.phone}`, 5, 600);
    if (!ok.success) return tooMany();

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "0.0.0.0";
    const result = await claimCustomer(db, {
      restaurantId: session.restaurantId,
      verifiedPhoneToken: body.verifiedToken,
      name: body.name,
      phoneRaw: body.phone,
      emailRaw: body.email,
      defaultCountry: body.defaultCountry,
      birthdayDay: body.birthdayDay,
      birthdayMonth: body.birthdayMonth,
      locale: pickLocale(body.locale, session.locale as never),
      acceptTerms: body.acceptTerms,
      marketingConsent: body.marketingConsent,
      policyVersion: POLICY_VERSION,
      source: "qr_claim",
      ipHash: hashIp(ip, env().IP_HASH_SALT),
      referralCode: body.referralCode ?? null,
      deviceFingerprint: body.deviceFingerprint ?? null,
      sessionId: body.sessionId,
      tableId: session.tableId,
    });
    if (!result.ok) return badRequest(result.error);
    return json(result);
  } catch {
    return serverError();
  }
}
