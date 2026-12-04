import { adminClient } from "@/lib/db/supabase";
import { requireStaff } from "@/lib/staff/auth";
import { aiProvider } from "@/lib/providers";
import { json, badRequest, unauthorized } from "@/lib/http";

// "Draft translation with AI". ALWAYS marked draft; never published to customers until human approves. (spec section 4 + hard rule 8)
export async function POST(req: Request) {
  const db = adminClient(); const staff = await requireStaff(req, db, "admin"); if (!staff) return unauthorized();
  const { text, target_locales, kind } = (await req.json().catch(() => ({}))) as { text?: string; target_locales?: string[]; kind?: string };
  if (!text) return badRequest("text_required");
  const locales = (target_locales ?? ["ar", "fr"]).filter((l) => l !== "en");

  const provider = aiProvider();
  const drafts: Record<string, string> = {};
  for (const locale of locales) {
    try {
      const turn = await provider.turn({
        system: `You translate restaurant ${kind ?? "menu"} text into ${locale}. Return ONLY the translation, no quotes. Keep it short.`,
        messages: [{ role: "user", content: text }],
        tools: [],
        model: "claude-haiku-4-5-20251001",
      });
      drafts[locale] = (turn.text || "").trim();
    } catch {
      drafts[locale] = ""; // leave for human; never invent
    }
  }
  // NOTE: caller stores these as status='draft'. Human must approve before publishing. (hard rule 8)
  return json({ source: text, drafts, status: "draft", note: "Machine drafts must be reviewed by a human and approved before publishing." });
}
