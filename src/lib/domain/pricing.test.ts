import { describe, it, expect } from "vitest";
import { priceCart, mergeCartLines, PricingError } from "./pricing";
import type { MenuItem } from "./types";

function item(over: Partial<MenuItem> = {}): MenuItem {
  return { id: "i1", category_id: "c", name: "Burger", description: null, price: 1299, photo_url: null, allergens: [], tags: [], available: true, sort_order: 0, translations: [], ...over };
}

describe("server-side price calculation (hard rule 3)", () => {
  it("recomputes from DB price, ignoring any client-supplied price", () => {
    const items = new Map([["i1", item({ price: 1299 })]]);
    // client sends only item_id + quantity; any injected price field is not even part of CartLine
    const cart = priceCart([{ item_id: "i1", quantity: 2 }], items, { currency: "USD" });
    expect(cart.subtotal).toBe(2598);
    expect(cart.lines[0]!.unit_price_snapshot).toBe(1299);
    expect(cart.lines[0]!.line_total).toBe(2598);
  });

  it("snapshots name + price at order time", () => {
    const items = new Map([["i1", item({ name: "Burger", price: 1000 })]]);
    const cart = priceCart([{ item_id: "i1", quantity: 1 }], items, { currency: "USD" });
    expect(cart.lines[0]!.name_snapshot).toBe("Burger");
    expect(cart.lines[0]!.unit_price_snapshot).toBe(1000);
  });

  it("unknown item rejected", () => expect(() => priceCart([{ item_id: "nope", quantity: 1 }], new Map(), { currency: "USD" })).toThrow(PricingError));
  it("unavailable item rejected", () => expect(() => priceCart([{ item_id: "i1", quantity: 1 }], new Map([["i1", item({ available: false })]]), { currency: "USD" })).toThrow(PricingError));
  it("invalid quantity rejected", () => { expect(() => priceCart([{ item_id: "i1", quantity: 0 }], new Map([["i1", item()]]), { currency: "USD" })).toThrow(); expect(() => priceCart([{ item_id: "i1", quantity: 1.5 }], new Map([["i1", item()]]), { currency: "USD" })).toThrow(); });
  it("empty cart rejected", () => expect(() => priceCart([], new Map(), { currency: "USD" })).toThrow());

  it("mergeCartLines combines duplicates", () => {
    const merged = mergeCartLines([{ item_id: "i1", quantity: 1 }, { item_id: "i1", quantity: 2 }]);
    expect(merged.length).toBe(1);
    expect(merged[0]!.quantity).toBe(3);
  });
});
