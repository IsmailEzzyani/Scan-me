import { describe, it, expect } from "vitest";
import { hasPermission, normalizeStaffRole } from "./permissions";
import { assertNoDemoUsersInProd, hashPin, requirePermission, signStaffToken } from "./auth";

describe("staff role permissions & guards", () => {
  it("enforces role matrix accurately", () => {
    expect(hasPermission("owner", "secrets:rotate")).toBe(true);
    expect(hasPermission("manager", "secrets:rotate")).toBe(false);
    expect(hasPermission("manager", "vouchers:manage")).toBe(true);
    expect(hasPermission("waiter", "vouchers:redeem")).toBe(true);
    expect(hasPermission("waiter", "settings:manage")).toBe(false);
    expect(hasPermission("host", "tables:session")).toBe(true);
    expect(hasPermission("host", "orders:ack")).toBe(false);
    expect(hasPermission("kitchen", "orders:status_kitchen")).toBe(true);
    expect(hasPermission("kitchen", "vouchers:redeem")).toBe(false);
    expect(hasPermission("runner", "orders:status_runner")).toBe(true);
    expect(hasPermission("runner", "menu:86")).toBe(false);
  });

  it("normalizes legacy roles", () => {
    expect(normalizeStaffRole("admin")).toBe("owner");
    expect(normalizeStaffRole("staff")).toBe("waiter");
  });

  it("rejects unauthenticated (401) and under-privileged (403) requests at route layer", async () => {
    const db = {} as never;
    const unauth = await requirePermission(new Request("http://localhost/api/test"), db, "orders:read");
    expect(unauth).toEqual({ ok: false, status: 401 });

    const kitchenToken = signStaffToken({ id: "k1", name: "Chef", role: "kitchen", restaurant_id: "r1" });
    const req = new Request("http://localhost/api/test", { headers: { Authorization: `Bearer ${kitchenToken}` } });
    const denied = await requirePermission(req, db, "vouchers:redeem");
    expect(denied).toEqual({ ok: false, status: 403 });
  });

  it("refuses demo users in production when ALLOW_DEMO_CREDENTIALS is not true", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevAllow = process.env.ALLOW_DEMO_CREDENTIALS;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.ALLOW_DEMO_CREDENTIALS;

    const dbWithDemo = {
      from: () => ({
        select: () => ({
          eq: async () => ({
            data: [{ id: "u1", pin_hash: hashPin("1234", "staffsalt") }],
          }),
        }),
      }),
    };

    try {
      await expect(assertNoDemoUsersInProd(dbWithDemo as never)).rejects.toThrow(/demo staff credentials/i);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevAllow !== undefined) process.env.ALLOW_DEMO_CREDENTIALS = prevAllow;
    }
  });
});
