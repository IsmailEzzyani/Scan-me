import { describe, it, expect } from "vitest";
import { redeemVoucher } from "./redeem";
import { claimCustomer } from "@/lib/gift/claim";
import { signVerifiedPhone } from "@/lib/domain/phoneVerification";
import { env } from "@/lib/env";

describe("voucher concurrency guards", () => {
  it("allows only one winner on parallel redeemVoucher calls", async () => {
    let status: "active" | "redeemed" = "active";

    const db = {
      from: (table: string) => {
        if (table === "vouchers") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "v1",
                    restaurant_id: "r1",
                    customer_id: "c1",
                    type: "birthday",
                    benefit_type: "percent",
                    benefit_value: 20,
                    item_ref: null,
                    code: "BDAY-AAAA-111",
                    status,
                    valid_from: new Date(Date.now() - 60_000).toISOString(),
                    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
                    rules: {},
                    source_ref: null,
                    redeemed_at: null,
                    redeemed_by: null,
                    bill_ref: null,
                    bill_total: null,
                  },
                }),
                eq: () => ({
                  maybeSingle: async () => ({ data: null }),
                  eq: () => ({ maybeSingle: async () => ({ data: null }) }),
                }),
              }),
            }),
            update: (patch: { status: "redeemed" }) => ({
              eq: (_col: string, _val: string) => ({
                eq: (_statusCol: string, expectedStatus: string) => ({
                  select: () => ({
                    maybeSingle: async () => {
                      if (status !== expectedStatus) return { data: null, error: null };
                      status = patch.status;
                      return { data: { id: "v1", status: "redeemed" }, error: null };
                    },
                  }),
                }),
              }),
            }),
          };
        }
        return {
          insert: async () => ({ data: null, error: null }),
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
        };
      },
    };

    const [r1, r2] = await Promise.all([
      redeemVoucher(db as never, { restaurantId: "r1", code: "BDAY-AAAA-111", redeemedBy: "staff-1", sessionId: "sess-1" }),
      redeemVoucher(db as never, { restaurantId: "r1", code: "BDAY-AAAA-111", redeemedBy: "staff-2", sessionId: "sess-1" }),
    ]);

    const okCount = [r1, r2].filter((r) => r.ok).length;
    const failReasons = [r1, r2].filter((r) => !r.ok).map((r) => (r as { error: string }).error);
    expect(okCount).toBe(1);
    expect(failReasons).toEqual(["already_redeemed"]);
  });

  it("handles parallel welcome gift claims via unique constraint 23505 so only one voucher is created", async () => {
    let insertedVoucher: Record<string, unknown> | null = null;
    const token = signVerifiedPhone("+14155552671", "r1", env().SESSION_SECRET);

    const db = {
      from: (table: string) => {
        if (table === "restaurants") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "r1", name: "Casa", timezone: "UTC", config: {} },
                }),
              }),
            }),
          };
        }
        if (table === "customers") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    maybeSingle: async () => ({
                      data: { id: "c1", name: "Guest", referral_code: "REF1" },
                    }),
                  }),
                }),
                maybeSingle: async () => ({ data: null }),
              }),
            }),
            update: () => ({ eq: async () => ({ data: null, error: null }) }),
          };
        }
        if (table === "vouchers") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => Promise.resolve({ data: insertedVoucher ? [insertedVoucher] : [] }),
                maybeSingle: async () => ({ data: null }),
              }),
            }),
            insert: (row: Record<string, unknown>) => ({
              select: () => ({
                maybeSingle: async () => {
                  if (insertedVoucher) {
                    return { data: null, error: { code: "23505", message: "duplicate key" } };
                  }
                  insertedVoucher = { id: "v-welcome-1", ...row };
                  return { data: insertedVoucher, error: null };
                },
              }),
            }),
          };
        }
        const insertResult = () => {
          const p = Promise.resolve({ data: null, error: null });
          return Object.assign(p, { select: () => ({ maybeSingle: async () => ({ data: { id: "row-1" }, error: null }) }) });
        };
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
          insert: insertResult,
          update: () => ({ eq: async () => ({ data: null, error: null }) }),
        };
      },
    };

    // Simulate race on select-then-insert by returning empty on initial select
    const origFrom = db.from;
    let calls = 0;
    db.from = (table: string) => {
      if (table === "vouchers") {
        return {
          select: () => ({
            eq: (_c: string, _v: string) => ({
              eq: (_c2: string, _v2: string) => {
                calls++;
                if (calls <= 2) return Promise.resolve({ data: [] });
                return {
                  in: () => ({
                    maybeSingle: async () => ({ data: insertedVoucher }),
                  }),
                };
              },
              maybeSingle: async () => ({ data: null }),
            }),
          }),
          insert: origFrom("vouchers").insert!,
        } as unknown as ReturnType<typeof origFrom>;
      }
      return origFrom(table);
    };

    const input = {
      restaurantId: "r1",
      verifiedPhoneToken: token,
      name: "Guest",
      phoneRaw: "+14155552671",
      emailRaw: "guest@example.com",
      birthdayDay: 10,
      birthdayMonth: 5,
      locale: "en",
      acceptTerms: true,
      marketingConsent: false,
      policyVersion: "1.0",
      source: "form",
    };

    const [c1, c2] = await Promise.all([claimCustomer(db as never, input), claimCustomer(db as never, input)]);
    expect(c1).toMatchObject({ ok: true });
    expect(c2).toMatchObject({ ok: true });
    if (c1.ok && c2.ok) {
      expect(c1.voucher?.id).toBe("v-welcome-1");
      expect(c2.voucher?.id).toBe("v-welcome-1");
    } else {
      throw new Error(`Expected both ok, got ${JSON.stringify([c1, c2])}`);
    }
  });
});
