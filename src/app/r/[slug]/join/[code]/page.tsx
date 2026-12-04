"use client";

import { use, useEffect } from "react";
import { AppShell } from "@/components/AppShell";
import { useTranslations } from "next-intl";

// Referral landing. Stash code; friend then scans a table QR to go through normal flow (consent + OTP). (spec section 7)
export default function JoinPage({ params }: { params: Promise<{ slug: string; code: string }> }) {
  const { slug, code } = use(params);
  const t = useTranslations("wallet");

  useEffect(() => {
    try {
      sessionStorage.setItem("tg_referral", code);
      // persist across the table scan
      document.cookie = `tg_referral=${encodeURIComponent(code)};path=/;max-age=86400;samesite=lax`;
    } catch { /* */ }
  }, [code]);

  void slug;
  return (
    <AppShell>
      <div className="flex flex-col gap-4 py-8 text-center">
        <h1 className="text-2xl font-bold">{t("referral")}</h1>
        <p className="text-muted-foreground">Scan the QR code on your table to get started. You&apos;ll receive a free appetizer, and your friend who invited you will be rewarded after your visit.</p>
        <p className="ltr-num text-sm text-muted-foreground" dir="ltr">ref: {code}</p>
      </div>
    </AppShell>
  );
}
