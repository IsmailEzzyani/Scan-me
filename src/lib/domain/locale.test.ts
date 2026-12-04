import { describe, it, expect } from "vitest";
import { pickLocale, isRtl, dir, localize, templateLanguageCode } from "./locale";

describe("locale", () => {
  it("supported en/ar/fr; default en; no auto-switch", () => { expect(pickLocale("ar")).toBe("ar"); expect(pickLocale("fr")).toBe("fr"); expect(pickLocale("de")).toBe("en"); expect(pickLocale(undefined)).toBe("en"); expect(pickLocale(null, "fr")).toBe("fr"); });
  it("RTL for ar", () => { expect(isRtl("ar")).toBe(true); expect(isRtl("en")).toBe(false); expect(dir("ar")).toBe("rtl"); expect(dir("fr")).toBe("ltr"); });
  it("template language codes", () => { expect(templateLanguageCode("ar")).toBe("ar"); expect(templateLanguageCode("fr")).toBe("fr"); });
});

describe("locale fallback + approved translations only (hard rule 8)", () => {
  const base = "Burger";
  it("approved translation for locale", () => expect(localize(base, [{ locale: "ar", value: "برجر", status: "approved" }], "ar")).toBe("برجر"));
  it("DRAFT translation NOT shown; fall back to English", () => expect(localize(base, [{ locale: "ar", value: "مسودة", status: "draft" }], "ar")).toBe(base));
  it("falls back to English approved then base", () => {
    expect(localize(base, [{ locale: "en", value: "Cheeseburger", status: "approved" }], "fr")).toBe("Cheeseburger");
    expect(localize(base, [], "fr")).toBe(base);
  });
  it("never publishes unapproved machine translation", () => expect(localize("Cake", [{ locale: "fr", value: "Gâteau", status: "draft" }], "fr")).not.toBe("Gâteau"));
});
