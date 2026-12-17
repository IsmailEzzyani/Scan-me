"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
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
  const [tableNumber, setTableNumber] = useState<string>("");
  const [savedWallet, setSavedWallet] = useState<string | null>(null);
  const referralCode =
    search.get("ref") ??
    (typeof sessionStorage !== "undefined" ? sessionStorage.getItem("tg_referral") ?? undefined : undefined) ??
    readCookie("tg_referral");

  useEffect(() => {
    try {
      const w = localStorage.getItem("tg_wallet") ?? sessionStorage.getItem("tg_wallet");
      if (w) setSavedWallet(w);
    } catch {
      /* ignore */
    }
  }, []);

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
        setTableNumber(String(session.tableNumber ?? ""));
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
  if (status === "invalid") {
    return (
      <AppShell>
        <div className="flex flex-col items-center gap-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
          <h1 className="text-xl font-semibold">{t("invalid_token")}</h1>
          <p className="text-sm text-muted-foreground">This QR code may have been rotated. Your waiter can open your table session or show an updated QR.</p>
          <Link href={`/menu?slug=${encodeURIComponent(slug)}`} className="w-full">
            <Button variant="outline" className="w-full">{t("continue_menu")}</Button>
          </Link>
        </div>
      </AppShell>
    );
  }

  const walletPath = savedWallet ? savedWallet.replace(/^https?:\/\/[^/]+/, "") : null;

  return (
    <AppShell>
      <section className="flex flex-col gap-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-primary">
          <span className="capitalize">{slug}</span>
          {tableNumber ? <span>· Table {tableNumber}</span> : null}
        </div>

        <h1 className="text-2xl font-extrabold tracking-tight">{t("headline")}</h1>
        <p className="text-base leading-relaxed text-muted-foreground">{t("body")}</p>

        <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          No spam · one gift per person · reply STOP anytime
        </p>

        <div className="flex flex-col gap-3 pt-1">
          <Button size="lg" className="shadow-sm" onClick={() => router.push(`/gift?slug=${encodeURIComponent(slug)}`)}>
            {t("yes")}
          </Button>
          <Button
            size="lg"
            variant="outline"
            onClick={() => {
              sessionStorage.setItem("tg_claim_later", "1");
              router.push(`/menu?slug=${encodeURIComponent(slug)}`);
            }}
          >
            {t("later")}
          </Button>
          {walletPath ? (
            <Link href={walletPath} className="pt-1 text-xs font-semibold text-primary underline">
              Welcome back — open My Wallet
            </Link>
          ) : null}
        </div>
      </section>
    </AppShell>
  );
}
