"use client";

import { useState, use } from "react";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";

const TAGS = ["food", "service", "speed", "ambiance", "value"] as const;

// Feedback: 1-5 stars + quick tags + optional comment. EVERY customer sees BOTH private + Google. (hard rule 1)
// No gating, no rewards, no prefilled/generated review text. Track google_clicked.
export default function FeedbackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations("feedback");
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);
  const [feedbackId, setFeedbackId] = useState<string | null>(null);

  // Google review URL is provided by the menu endpoint / server; fallback placeholder. NOT gated by rating.
  const googleUrl = `https://search.google.com/local/writereview?placeid=${process.env.NEXT_PUBLIC_GOOGLE_PLACE_ID ?? ""}`;

  function toggleTag(tag: string) { setTags((x) => x.includes(tag) ? x.filter((y) => y !== tag) : [...x, tag]); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (rating < 1) return;
    const res = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: id, rating, tags, comment }) });
    const data = await res.json().catch(() => ({}));
    setFeedbackId(data.id ?? null);
    setSent(true);
  }

  async function googleClicked() {
    // track google_clicked (no PII); open link in new tab. NOT gated, NOT rewarded.
    await fetch("/api/feedback/google-clicked", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: id, feedbackId }) }).catch(() => {});
  }

  if (sent) {
    return (
      <AppShell>
        <div className="flex flex-col gap-4 py-8 text-center">
          <h1 className="text-2xl font-bold">{t("thanks")}</h1>
          {/* still shown to everyone, regardless of rating */}
          <a href={googleUrl} target="_blank" rel="noopener noreferrer" onClick={googleClicked} className="block"><Button className="w-full">{t("google")}</Button></a>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <form onSubmit={submit} className="flex flex-col gap-4 py-4">
        <h1 className="text-xl font-bold">{t("title")}</h1>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("stars")}</legend>
          <div className="flex gap-1" role="radiogroup" aria-label={t("stars")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} onClick={() => setRating(n)} className={`tap flex-1 rounded-md border text-lg ${rating >= n ? "bg-primary text-primary-foreground" : ""}`}>★</button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("tags")}</legend>
          <div className="flex flex-wrap gap-2">
            {TAGS.map((tag) => <button key={tag} type="button" onClick={() => toggleTag(tag)} className={`tap rounded-full border px-3 py-1 text-sm ${tags.includes(tag) ? "bg-primary text-primary-foreground" : ""}`}>{t(tag)}</button>)}
          </div>
        </fieldset>

        <label className="flex flex-col gap-1 text-sm">{t("comment")}<textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} className="rounded-md border px-3 py-2" rows={3} /></label>

        <Button type="submit" disabled={rating < 1}>{t("submit")}</Button>

        {/* BOTH options always visible; Google shown to all ratings; no review text generated */}
        <div className="rounded-lg border p-3">
          <p className="mb-2 text-sm font-medium">{t("private")}</p>
          <a href={googleUrl} target="_blank" rel="noopener noreferrer" onClick={googleClicked} className="block"><Button variant="outline" className="w-full">{t("google")}</Button></a>
        </div>
      </form>
    </AppShell>
  );
}
