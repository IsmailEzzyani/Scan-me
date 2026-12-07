import { env } from "@/lib/env";
import { json, notFound } from "@/lib/http";
import { mockEmail, mockSms, mockWhatsapp } from "@/lib/providers";

export const dynamic = "force-dynamic";

function isEnabled(): boolean {
  return env().ENABLE_DEV_OUTBOX || process.env.NODE_ENV !== "production";
}

export async function GET() {
  if (!isEnabled()) return notFound("dev_outbox_disabled");
  return json({
    ok: true,
    whatsapp: [...mockWhatsapp.outbox].reverse(),
    sms: [...mockSms.outbox].reverse(),
    email: [...mockEmail.outbox].reverse(),
  });
}

export async function DELETE() {
  if (!isEnabled()) return notFound("dev_outbox_disabled");
  mockWhatsapp.outbox.length = 0;
  mockSms.outbox.length = 0;
  mockEmail.outbox.length = 0;
  return json({ ok: true });
}
