import { describe, it, expect, beforeEach } from "vitest";
import { createOrder } from "./createOrder";
import { mockWhatsapp } from "@/lib/providers";

function createOrderMockDb() {
  const insertedOrderItems: unknown[] = [];
  const insertedOrders: unknown[] = [];
  const mockDb = {
    rpc: async () => ({ data: 42, error: null }),
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, _val: unknown) => ({
          eq: () => ({ maybeSingle: async () => ({ data: null }) }),
          maybeSingle: async () => {
            if (table === "sessions") return { data: { id: "s1", table_id: "t1" } };
            if (table === "restaurants") return { data: { currency: "USD", name: "Casa Table", config: { order_delivery: "whatsapp", staff_whatsapp_numbers: ["+15550001111"] } } };
            return { data: null };
          },
        }),
        in: () => ({
          eq: async () => ({
            data: table === "menu_items"
              ? [{ id: "item-1", restaurant_id: "r1", category_id: "c1", name: "Hummus", description: "Dip", price: 690, allergens: [], tags: [], available: true, sort_order: 1, kind: "food" }]
              : [],
          }),
          then: undefined,
        }),
      }),
      insert: (rows: unknown) => {
        if (table === "order_items") insertedOrderItems.push(rows);
        if (table === "orders") insertedOrders.push(rows);
        return {
          select: () => ({
            maybeSingle: async () => ({
              data: { id: "ord-1", number: 42, subtotal: (rows as { subtotal?: number }).subtotal ?? 0 },
              error: null,
            }),
          }),
        };
      },
      update: () => ({ eq: async () => ({ data: null, error: null }) }),
    }),
  };

  // handle menu_item_translations `.in()` directly without `.eq()`
  const origFrom = mockDb.from;
  mockDb.from = (table: string) => {
    const chain = origFrom(table);
    if (table === "menu_item_translations") {
      return {
        ...chain,
        select: () => ({
          in: async () => ({ data: [] }),
        }),
      } as unknown as ReturnType<typeof origFrom>;
    }
    return chain;
  };

  return { mockDb, insertedOrderItems, insertedOrders };
}

describe("createOrder server-side pricing & no PII in staff WhatsApp", () => {
  beforeEach(() => {
    mockWhatsapp.outbox.length = 0;
  });

  it("ignores any tampered client price and computes subtotal strictly from DB", async () => {
    const { mockDb, insertedOrderItems } = createOrderMockDb();
    const tamperedLine = { item_id: "item-1", quantity: 2, price: 1, unit_price: 0, total: 1 } as never;

    const res = await createOrder(mockDb as never, {
      restaurantId: "r1",
      sessionId: "s1",
      tableId: "t1",
      customerId: "cust-1",
      tableNumber: "3",
      lines: [tamperedLine],
      orderDelivery: "whatsapp",
    });

    expect(res).toEqual({ ok: true, orderId: "ord-1", number: 42, subtotal: 1380 });
    expect(insertedOrderItems[0]).toEqual([
      {
        order_id: "ord-1",
        item_id: "item-1",
        name_snapshot: "Hummus",
        unit_price_snapshot: 690,
        quantity: 2,
        notes: null,
      },
    ]);
  });

  it("builds staff_new_order WhatsApp message without customer PII", async () => {
    const { mockDb } = createOrderMockDb();
    await createOrder(mockDb as never, {
      restaurantId: "r1",
      sessionId: "s1",
      tableId: "t1",
      customerId: "cust-secret-id",
      tableNumber: "3",
      lines: [{ item_id: "item-1", quantity: 1 }],
      orderDelivery: "whatsapp",
    });

    expect(mockWhatsapp.outbox.length).toBe(1);
    const serialized = JSON.stringify(mockWhatsapp.outbox[0]);
    expect(serialized).toContain("staff_new_order");
    expect(serialized).toContain("Hummus");
    expect(serialized).not.toContain("cust-secret-id");
    expect(serialized).not.toMatch(/email|phone|@example/i);
  });
});
