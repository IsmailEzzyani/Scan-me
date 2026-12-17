import { describe, it, expect } from "vitest";
import { dispatchDueMessages } from "./dispatch";
import { MockWhatsAppProvider } from "@/lib/providers/whatsapp";
import { MockSmsProvider } from "@/lib/providers/sms";

describe("dispatchDueMessages idempotency & retry safety", () => {
  it("does not double-send when retried or executed concurrently", async () => {
    let msgStatus = "scheduled";
    const wa = new MockWhatsAppProvider();
    const sms = new MockSmsProvider();

    const scheduledRow = {
      id: "sm-1",
      restaurant_id: "r1",
      customer_id: "c1",
      template_key: "gift_reminder",
      params: { restaurant: "Casa", name: "Ali", code: "GIFT-1", expires_at: "2026-12-31", wallet_url: "http://x" },
      channel: "whatsapp",
      scheduled_for: "2026-12-01T12:00:00Z",
      status: "scheduled",
      idempotency_key: "rem:v1:5",
      category: "marketing",
    };

    const db = {
      from: (table: string) => {
        if (table === "scheduled_messages") {
          return {
            select: () => ({
              eq: (_c: string, st: string) => ({
                lte: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: msgStatus === st ? [scheduledRow] : [],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            update: (patch: { status?: string }) => ({
              eq: (_c1: string, _id: string) => {
                const exec = async () => {
                  if (patch.status) msgStatus = patch.status;
                  return { data: null, error: null };
                };
                return {
                  eq: (_c2: string, expected: string) => ({
                    select: () => ({
                      maybeSingle: async () => {
                        if (msgStatus !== expected) return { data: null };
                        msgStatus = patch.status ?? msgStatus;
                        return { data: { id: "sm-1" } };
                      },
                    }),
                  }),
                  then: (res: (v: unknown) => void, rej: (e: unknown) => void) => exec().then(res, rej),
                };
              },
            }),
          };
        }
        if (table === "restaurants") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "r1", timezone: "UTC", config: { max_marketing_messages_per_customer_per_30_days: 4 } },
                }),
              }),
            }),
          };
        }
        if (table === "customers") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "c1", phone_e164: "+15551234567", email: "a@b.com", locale: "en", suppressed: false, number_on_whatsapp: true },
                }),
              }),
            }),
          };
        }
        if (table === "vouchers") {
          return {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: "active" } }) }) }),
          };
        }
        if (table === "consents") {
          return {
            select: () => ({
              eq: async () => ({
                data: [{ id: "co1", customer_id: "c1", purpose: "marketing", channel: "whatsapp", granted_at: "2026-11-01T00:00:00Z", revoked_at: null }],
              }),
            }),
          };
        }
        if (table === "message_log") {
          return {
            select: () => ({
              eq: (_c: string, _v: string) => ({
                in: () => ({ maybeSingle: async () => ({ data: null }) }),
                eq: () => ({
                  gte: () => ({
                    in: async () => ({ count: 0 }),
                  }),
                }),
              }),
            }),
            insert: () => ({
              select: () => ({ maybeSingle: async () => ({ data: { id: "log-1" } }) }),
            }),
            update: () => ({ eq: async () => ({ data: null, error: null }) }),
          };
        }
        return {
          insert: async () => ({ data: null, error: null }),
          update: () => ({ eq: async () => ({ data: null, error: null }) }),
        };
      },
    };

    const now = new Date("2026-12-01T13:00:00Z"); // within 09:00-21:00 UTC
    const [res1, res2] = await Promise.all([
      dispatchDueMessages({ db: db as never, wa, sms, smsFallbackEnabled: true, now }),
      dispatchDueMessages({ db: db as never, wa, sms, smsFallbackEnabled: true, now }),
    ]);

    expect(res1.sent + res2.sent).toBe(1);
    expect(wa.outbox.length).toBe(1);
  });

  it("holds scheduled messages when sending_paused kill switch is enabled", async () => {
    const wa = new MockWhatsAppProvider();
    const sms = new MockSmsProvider();
    let updatedStatus = "scheduled";

    const db = {
      from: (table: string) => {
        if (table === "scheduled_messages") {
          return {
            select: () => ({
              eq: () => ({
                lte: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [{
                        id: "sm-paused",
                        restaurant_id: "r1",
                        customer_id: "c1",
                        template_key: "gift_reminder",
                        params: {},
                        channel: "whatsapp",
                        scheduled_for: "2026-12-01T12:00:00Z",
                        status: "scheduled",
                        idempotency_key: "rem:paused",
                        category: "marketing",
                      }],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            update: (patch: { status?: string }) => ({
              eq: async () => {
                if (patch.status) updatedStatus = patch.status;
                return { data: null, error: null };
              },
            }),
          };
        }
        if (table === "restaurants") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "r1", timezone: "UTC", config: { sending_paused: true } },
                }),
              }),
            }),
          };
        }
        return {};
      },
    };

    const res = await dispatchDueMessages({ db: db as never, wa, sms, smsFallbackEnabled: true, now: new Date("2026-12-01T13:00:00Z") });
    expect(res.held).toBe(1);
    expect(res.sent).toBe(0);
    expect(updatedStatus).toBe("held");
    expect(wa.outbox.length).toBe(0);
  });
});
