import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";
import { pickLocale, isLocale, type Locale } from "@/lib/domain/locale";

export const LOCALE_COOKIE = "tg_locale";

export default getRequestConfig(async () => {
  const store = await cookies();
  const fromCookie = store.get(LOCALE_COOKIE)?.value;
  const locale: Locale = pickLocale(fromCookie, "en");
  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});

export function supportedLocales(): Locale[] {
  return ["en", "ar", "fr"];
}
export { isLocale };
