"use client";

import { useEffect } from "react";
import Link from "next/link";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { useTranslations } from "next-intl";

export function AppShell({ children, allergen = true }: { children: React.ReactNode; allergen?: boolean }) {
  const t = useTranslations("common");
  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-background">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-card/95 px-4 py-3 shadow-sm backdrop-blur">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            TG
          </span>
          <span>{t("app_name")}</span>
        </Link>
        <LanguageSwitcher />
      </header>
      <main className="flex-1 px-4 py-5">{children}</main>
      {allergen ? <p className="border-t bg-card/60 px-4 py-3 text-center text-xs text-muted-foreground">{t("allergen_disclaimer")}</p> : null}
    </div>
  );
}
