// Phone normalization to E.164. Forgiving input handling. (spec section 5.3)

import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

export interface NormalizedPhone {
  e164: string;
  country?: string;
  national?: string;
}

/** Normalize a phone string; `defaultCountry` used when no +country code present. Returns null if invalid. */
export function normalizePhone(raw: string, defaultCountry: CountryCode = "US"): NormalizedPhone | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  const parsed = parsePhoneNumberFromString(cleaned, defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  return { e164: parsed.number, country: parsed.country, national: parsed.formatNational() };
}

export function normalizeEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  return e;
}
