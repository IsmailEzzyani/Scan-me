import { z } from "zod";
import { adminClient } from "@/lib/db/supabase";
import { json, serverError } from "@/lib/http";

const Body = z.object({ orderId: z.string().uuid().optional(), feedbackId: z.string().uuid().nullable().optional(), sessionId: z.string().optional() });

// Track google_clicked. Never gates, never rewards, never writes review text. (hard rule 1)
export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try { body = Body.parse(await req.json()); } catch { return json({ ok: true }); }
  try {
    const db = adminClient();
    if (body.feedbackId) await db.from("feedback").update({ google_clicked: true }).eq("id", body.feedbackId);
    await db.from("events").insert({ name: "google_clicked", properties: {}, created_at: new Date().toISOString() });
    return json({ ok: true });
  } catch { return serverError(); }
}
