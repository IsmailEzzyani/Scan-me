// Money is always integer minor units (e.g. cents) to avoid floating point. Server-side only.

export function roundMinor(n: number): number {
  return Math.round(n + Number.EPSILON);
}

export function percentOf(amountMinor: number, percent: number): number {
  return roundMinor((amountMinor * percent) / 100);
}

export function formatMoney(amountMinor: number, currency: string, locale = "en"): string {
  const value = amountMinor / 100;
  try {
    return new Intl.NumberFormat(localeForIntl(locale), {
      style: "currency",
      currency,
      // Western digits by default, even in Arabic (hard requirement).
      numberingSystem: "latn",
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function localeForIntl(locale: string): string {
  if (locale === "ar") return "ar-u-nu-latn";
  return locale;
}
