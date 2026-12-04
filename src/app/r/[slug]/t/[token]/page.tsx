"use client";

import { useEffect, useState, use } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";

function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]!) : undefined;
}

export default function QrLanding({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = use(params);
  const t = useTranslations("gift");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const search = useSearchParams();
  const [status, setStatus] = useState<"loading" | "ready" | "invalid">("loading");
  const referralCode =
    search.get("ref") ??
    (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_referral") ?? undefined : undefined) ??
    readCookie("tg_referral");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slug, token, locale, fingerprint: navigator.userAgent.slice(0, 80) }),
        });
        if (!res.ok) {
          if (!cancelled) setStatus("invalid");
          return;
        }
        const session = await res.json();
        if (cancelled) return;
        sessionStorage.setItem("tg_session", JSON.stringify({ ...session, slug, referralCode }));
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("invalid");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, token, locale, referralCode]);

  if (status === "loading") return <AppShell><p className="py-12 text-center text-muted-foreground">{tc("loading")}</p></AppShell>;
  if (status === "invalid")
    return (
      <AppShell>
        <div className="flex flex-col items-center gap-4 py-16 text-center">
          <h1 className="text-xl font-semibold">{t("invalid_token")}</h1>
          <p className="text-sm text-muted-foreground">{tc("error")}</p>
        </div>
      </AppShell>
    );

  return (
    <AppShell>
      <section className="flex flex-col gap-5 rounded-2xl border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-lg font-bold text-primary">
          ★
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{t("headline")}</h1>
        <p className="text-base leading-relaxed text-muted-foreground">{t("body")}</p>
        <div className="flex flex-col gap-3 pt-1">
          <Button size="lg" className="shadow-sm" onClick={() => router.push(`/gift?slug=${encodeURIComponent(slug)}`)}>{t("yes")}</Button>
          <Button size="lg" variant="outline" onClick={() => { sessionStorage.setItem("tg_claim_later", "1"); router.push(`/menu?slug=${encodeURIComponent(slug)}`); }}>{t("later")}</Button>
        </div>
      </section>
    </AppShell>
  );
}
