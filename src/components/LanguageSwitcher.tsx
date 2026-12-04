"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

const LANGS: Array<{ code: string; label: string; lang: string }> = [
  { code: "en", label: "EN", lang: "English" },
  { code: "ar", label: "العربية", lang: "Arabic" },
  { code: "fr", label: "Français", lang: "French" },
];

// Visible on EVERY customer page, header. Persists cookie + customer.locale. No auto-switch. (spec section 4)
export function LanguageSwitcher() {
  const locale = useLocale();
  const t = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  async function choose(code: string) {
    await fetch("/api/locale", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale: code }) });
    startTransition(() => router.refresh());
  }

  return (
    <nav aria-label={t("language")} className="flex items-center gap-1" data-pending={pending}>
      {LANGS.map((l) => (
        <button
          key={l.code}
          type="button"
          onClick={() => choose(l.code)}
          aria-current={locale === l.code ? "true" : undefined}
          className={`tap rounded-md px-3 py-2 text-sm font-medium ${locale === l.code ? "bg-primary text-primary-foreground" : "bg-secondary"}`}
          lang={l.code}
        >
          {l.label}
        </button>
      ))}
    </nav>
  );
}
