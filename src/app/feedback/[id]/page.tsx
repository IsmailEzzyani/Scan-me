"use client";

import { useEffect, useState, use } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";

const TAGS = ["food", "service", "speed", "ambiance", "value"] as const;
const EMOJIS = ["😞", "😕", "😐", "😊", "🤩"];

// Feedback: 1-5 stars + quick tags + optional comment. EVERY customer sees BOTH private + Google. (hard rule 1)
export default function FeedbackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations("feedback");
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [sent, setSent] = useState(false);
  const [feedbackId, setFeedbackId] = useState<string | null>(null);
  const [walletPath, setWalletPath] = useState<string | null>(null);

  const googleUrl = `https://search.google.com/local/writereview?placeid=${process.env.NEXT_PUBLIC_GOOGLE_PLACE_ID ?? ""}`;

  useEffect(() => {
    try {
      if (localStorage.getItem(`tg_fb_${id}`) === "1") setSent(true);
      const w = localStorage.getItem("tg_wallet") ?? sessionStorage.getItem("tg_wallet");
      if (w) setWalletPath(w.replace(/^https?:\/\/[^/]+/, ""));
    } catch {
      /* ignore */
    }
  }, [id]);

  function toggleTag(tag: string) { setTags((x) => x.includes(tag) ? x.filter((y) => y !== tag) : [...x, tag]); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (rating < 1) return;
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: id, rating, tags, comment }),
    });
    const data = await res.json().catch(() => ({}));
    setFeedbackId(data.id ?? null);
    try { localStorage.setItem(`tg_fb_${id}`, "1"); } catch { /* ignore */ }
    setSent(true);
  }

  async function googleClicked() {
    await fetch("/api/feedback/google-clicked", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: id, feedbackId }),
    }).catch(() => {});
  }

  if (sent) {
    return (
      <AppShell>
        <div className="flex flex-col gap-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
          <h1 className="text-2xl font-bold">{t("thanks")}</h1>
          {/* Google review always shown regardless of rating, never rewarded */}
          <a href={googleUrl} target="_blank" rel="noopener noreferrer" onClick={googleClicked} className="block">
            <Button className="w-full">{t("google")}</Button>
          </a>
          {walletPath ? (
            <Link href={walletPath} className="block">
              <Button variant="outline" className="w-full">Open My Wallet &amp; Invite Friends</Button>
            </Link>
          ) : null}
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
          <div className="flex gap-1.5" role="radiogroup" aria-label={t("stars")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} stars`}
                onClick={() => setRating(n)}
                className={`tap flex-1 rounded-xl border py-2 text-xl ${rating === n ? "border-primary bg-primary text-primary-foreground shadow-sm" : "bg-card"}`}
              >
                {EMOJIS[n - 1]}
              </button>
            ))}
          </div>
        </fieldset>

        {rating > 0 ? (
          <>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">{t("tags")}</legend>
              <div className="flex flex-wrap gap-2">
                {TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`tap rounded-full border px-3 py-1 text-sm ${tags.includes(tag) ? "bg-primary text-primary-foreground" : "bg-card"}`}
                  >
                    {t(tag)}
                  </button>
                ))}
              </div>
            </fieldset>

            <label className="flex flex-col gap-1 text-sm">
              {rating <= 2 ? t("private") : t("comment")}
              <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} className="rounded-xl border bg-card px-3 py-2" rows={3} />
            </label>

            <Button type="submit" size="lg">{t("submit")}</Button>
          </>
        ) : null}

        {/* BOTH options always visible; Google shown to all ratings; never rewarded */}
        <div className="rounded-xl border bg-card p-3">
          <p className="mb-2 text-xs text-muted-foreground">{t("private")}</p>
          <a href={googleUrl} target="_blank" rel="noopener noreferrer" onClick={googleClicked} className="block">
            <Button type="button" variant="outline" className="w-full">{t("google")}</Button>
          </a>
        </div>
      </form>
    </AppShell>
  );
}
