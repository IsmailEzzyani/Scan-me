import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { verifyWalletLink } from "@/lib/domain/walletLink";
import { env } from "@/lib/env";
import { json, badRequest, unauthorized, zodError } from "@/lib/http";

const Body = z.object({
  token: z.string().min(1),
  email: z.string().email().optional().or(z.literal("")),
  channelPreference: z.enum(["whatsapp", "sms"]).optional(),
  snoozeDays: z.number().int().min(0).max(90).optional(),
});

export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return e instanceof z.ZodError ? zodError(e) : badRequest("invalid_json");
  }

  const verified = verifyWalletLink(body.token, env().WALLET_LINK_SECRET);
  if (!verified.ok) return unauthorized(verified.reason);

  const db = adminClient();
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.email !== undefined) patch.email = body.email.trim().toLowerCase() || null;
  if (body.channelPreference) patch.channel_preference = body.channelPreference;
  if (body.snoozeDays !== undefined) {
    patch.snooze_until = body.snoozeDays > 0
      ? new Date(Date.now() + body.snoozeDays * 86_400_000).toISOString()
      : null;
  }

  await db.from("customers").update(patch).eq("id", verified.payload.customer_id);
  return json({ ok: true });
}
