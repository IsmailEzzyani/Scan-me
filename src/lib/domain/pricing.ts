// Server-side price calculation. NEVER trust client or AI prices. (hard rule #3)

import type { CartLine, MenuItem, PricedCart, PricedLine } from "./types";

export type { CartLine };
import { localize, type Locale } from "./locale";

export class PricingError extends Error {
  constructor(
    message: string,
    public code: "unknown_item" | "unavailable" | "invalid_quantity" | "no_items",
  ) {
    super(message);
    this.name = "PricingError";
  }
}

export interface PriceOptions {
  locale?: Locale;
  currency: string;
  maxQuantityPerLine?: number;
}

/**
 * Recompute totals from authoritative menu items in the DB.
 * Unknown/unavailable items are rejected; quantity sanity-checked.
 */
export function priceCart(lines: CartLine[], items: Map<string, MenuItem>, opts: PriceOptions): PricedCart {
  if (!lines || lines.length === 0) throw new PricingError("Cart is empty", "no_items");
  const maxQ = opts.maxQuantityPerLine ?? 99;
  const priced: PricedLine[] = [];
  let subtotal = 0;

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > maxQ) {
      throw new PricingError(`Invalid quantity for ${line.item_id}`, "invalid_quantity");
    }
    const item = items.get(line.item_id);
    if (!item) throw new PricingError(`Unknown item ${line.item_id}`, "unknown_item");
    if (!item.available) throw new PricingError(`Item ${line.item_id} unavailable`, "unavailable");

    const name = localize(item.name, item.translations.map((t) => ({ locale: t.locale, value: t.name, status: t.status })), opts.locale ?? "en");
    const lineTotal = item.price * line.quantity;
    subtotal += lineTotal;
    priced.push({
      item_id: item.id,
      name_snapshot: name,
      unit_price_snapshot: item.price,
      quantity: line.quantity,
      notes: line.notes ?? null,
      line_total: lineTotal,
      kind: item.kind ?? "food",
    });
  }
  return { lines: priced, subtotal, currency: opts.currency };
}

/** Merge duplicate lines for the same item (cart normalization). */
export function mergeCartLines(lines: CartLine[]): CartLine[] {
  const map = new Map<string, CartLine>();
  for (const l of lines) {
    const existing = map.get(l.item_id);
    if (existing) {
      existing.quantity += l.quantity;
      if (l.notes) existing.notes = [existing.notes, l.notes].filter(Boolean).join("; ");
    } else {
      map.set(l.item_id, { ...l });
    }
  }
  return [...map.values()];
}
