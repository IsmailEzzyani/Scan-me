import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db/supabase", () => ({
  adminClient: () => ({}),
}));

import { GET as analyticsGet } from "./analytics/route";
import { GET as auditGet } from "./audit/route";
import { GET as customersGet } from "./customers/route";
import { GET as tablesGet } from "./tables/route";
import { GET as settingsGet } from "./settings/route";
import { GET as vouchersGet } from "./vouchers/route";

describe("admin routes authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests with 401 across admin routes", async () => {
    const handlers = [analyticsGet, auditGet, customersGet, tablesGet, settingsGet, vouchersGet];
    for (const handler of handlers) {
      const res = await handler(new Request("http://localhost/api/admin/test"));
      expect(res.status).toBe(401);
    }
  });

  it("rejects forged bearer tokens with 401", async () => {
    const req = new Request("http://localhost/api/admin/tables", {
      headers: { Authorization: "Bearer forged.token" },
    });
    const res = await tablesGet(req);
    expect(res.status).toBe(401);
  });
});
