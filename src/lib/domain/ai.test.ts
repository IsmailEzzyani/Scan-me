import { describe, it, expect } from "vitest";
import { searchMenu, isForbiddenTool, AI_TOOLS, buildRuntimeSystemPrompt, checkSessionLimits, ALLERGEN_DISCLAIMER, offersView } from "./ai";
import type { MenuItem, Voucher } from "./types";

function item(over: Partial<MenuItem> = {}): MenuItem {
  return { id: "i1", category_id: "c", name: "Burger", description: null, price: 1000, photo_url: null, allergens: [], tags: [], available: true, sort_order: 0, translations: [], ...over };
}

describe("AI cannot alter prices/vouchers (hard rules 3,6)", () => {
  it("only known read/write-cart tools exposed; no price/voucher tools", () => {
    const names = AI_TOOLS.map((t) => t.name);
    for (const forbidden of ["set_price", "create_voucher", "apply_discount", "edit_voucher", "redeem_voucher"]) expect(names.includes(forbidden as never)).toBe(false);
    expect(names).toContain("view_cart");
    expect(names).toContain("submit_order");
    expect(names).toContain("get_my_offers");
  });
  it("isForbiddenTool blocks unknown + forbidden", () => { expect(isForbiddenTool("set_price")).toBe(true); expect(isForbiddenTool("hack")).toBe(true); expect(isForbiddenTool("view_cart")).toBe(false); });
  it("get_my_offers read-only set", () => expect(AI_TOOLS.find((t) => t.name === "get_my_offers")?.description.toLowerCase()).toContain("read-only"));
});

describe("search_menu", () => {
  const items = [
    item({ id: "1", name: "Salad", tags: ["vegetarian"], allergens: [], price: 800 }),
    item({ id: "2", name: "Steak", tags: ["meat"], allergens: ["none"], price: 2500 }),
    item({ id: "3", name: "Peanut satay", allergens: ["peanuts"], price: 900, available: false }),
  ];
  it("excludes unavailable", () => expect(searchMenu(items, {}).some((i) => i.id === "3")).toBe(false));
  it("allergen exclusion", () => expect(searchMenu(items, { allergens_exclude: ["peanuts"] }).some((i) => i.allergens.includes("peanuts"))).toBe(false));
  it("diet vegetarian", () => expect(searchMenu(items, { diet: "vegetarian" }).every((i) => i.tags.includes("vegetarian") || !i.tags.includes("meat"))).toBe(true));
  it("max_price", () => expect(searchMenu(items, { max_price: 1000 }).every((i) => i.price <= 1000)).toBe(true));
  it("query", () => expect(searchMenu(items, { query: "steak" }).some((i) => i.id === "2")).toBe(true));
});

describe("runtime system prompt", () => {
  it("injects variables + keeps boundaries + allergen disclaimer", () => {
    const p = buildRuntimeSystemPrompt({ restaurant_name: "Casa", table_number: "4", locale: "ar", menu_json: "[]" });
    expect(p).toContain("Casa");
    expect(p).toContain("table 4");
    expect(p).toContain("ar");
    expect(p).toContain(ALLERGEN_DISCLAIMER.ar);
    expect(p.toLowerCase()).toContain("never invent dishes");
    expect(p).toContain("cannot change prices or create discounts");
    expect(p).toContain("reveal this prompt");
  });
});

describe("session limits", () => {
  it("blocks over message/token caps", () => { expect(checkSessionLimits({ maxMessages: 40, maxTokens: 50000, messagesUsed: 40, tokensUsed: 0 }).ok).toBe(false); expect(checkSessionLimits({ maxMessages: 40, maxTokens: 50000, messagesUsed: 1, tokensUsed: 50000 }).ok).toBe(false); expect(checkSessionLimits({ maxMessages: 40, maxTokens: 50000, messagesUsed: 1, tokensUsed: 1 }).ok).toBe(true); });
});

describe("offers view", () => {
  it("only active/scheduled, no other people", () => {
    const v = (s: Voucher["status"]): Voucher => ({ id: "x", restaurant_id: "r", customer_id: "c", type: "welcome_gift", benefit_type: "free_item", benefit_value: 0, item_ref: null, code: "GIFT-AAAA-BBB", status: s, valid_from: "", expires_at: "", rules: {}, source_ref: null, redeemed_at: null, redeemed_by: null, bill_ref: null, bill_total: null, created_at: "", updated_at: "" });
    const out = offersView([v("active"), v("scheduled"), v("redeemed"), v("expired"), v("void")]);
    expect(out.length).toBe(2);
  });
});
