import { cookies } from "next/headers";
import { pickLocale } from "@/lib/domain/locale";
import { LOCALE_COOKIE } from "@/i18n/request";
import { NextResponse } from "next/server";

// Persist language choice in a cookie. NOT auto-switch. (spec section 4)
export async function POST(req: Request) {
  const { locale } = (await req.json().catch(() => ({}))) as { locale?: string };
  const value = pickLocale(locale, "en");
  const store = await cookies();
  store.set(LOCALE_COOKIE, value, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return NextResponse.json({ ok: true, locale: value });
}
