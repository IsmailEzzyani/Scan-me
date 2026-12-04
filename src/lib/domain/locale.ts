import { LOCALES, DEFAULT_LOCALE, RTL_LOCALES, type Locale } from "./types";

export type { Locale };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Pick a supported locale; never auto-switch, just fall back. */
export function pickLocale(candidate: unknown, fallback: Locale = DEFAULT_LOCALE): Locale {
  return isLocale(candidate) ? candidate : fallback;
}

export function isRtl(locale: Locale): boolean {
  return (RTL_LOCALES as readonly string[]).includes(locale);
}

export function dir(locale: Locale): "rtl" | "ltr" {
  return isRtl(locale) ? "rtl" : "ltr";
}

/**
 * Locale fallback for translated content:
 * requested locale -> English -> base field. ONLY approved translations are used;
 * draft machine translations never reach customers (hard rule #8).
 */
export function localize(
  base: string,
  translations: { locale: Locale; value?: string | null; status?: string }[] | undefined,
  locale: Locale,
): string {
  if (!translations || translations.length === 0) return base;
  const approved = translations.filter((t) => t.status === undefined || t.status === "approved");
  const forLocale = approved.find((t) => t.locale === locale && t.value && t.value.trim() !== "");
  if (forLocale?.value) return forLocale.value;
  const en = approved.find((t) => t.locale === "en" && t.value && t.value.trim() !== "");
  if (en?.value) return en.value;
  return base;
}

/** Map our locale to a WhatsApp/template language code. */
export function templateLanguageCode(locale: Locale): "en" | "ar" | "fr" {
  return locale;
}
