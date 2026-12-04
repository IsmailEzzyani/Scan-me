import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { verifyWhatsAppSignature, verifyWebhookChallenge, sanitizeParam, buildTemplateComponents, MockWhatsAppProvider } from "./whatsapp";

describe("WhatsApp webhook signature (spec section 16)", () => {
  const secret = "appsecret";
  const body = JSON.stringify({ entry: [] });
  const sig = "sha256=" + createHmac("sha256", secret).update(body, "utf8").digest("hex");
  it("valid signature", () => expect(verifyWhatsAppSignature(body, sig, secret)).toBe(true));
  it("tampered body rejected", () => expect(verifyWhatsAppSignature(body + "x", sig, secret)).toBe(false));
  it("missing header rejected", () => expect(verifyWhatsAppSignature(body, null, secret)).toBe(false));
  it("GET verification", () => { const q = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "tok", "hub.challenge": "42" }); expect(verifyWebhookChallenge(q, "tok")).toEqual({ ok: true, challenge: "42" }); expect(verifyWebhookChallenge(q, "wrong").ok).toBe(false); });
});

describe("template params safe (no line breaks in variables)", () => {
  it("sanitizeParam strips newlines/tabs + collapses spaces", () => expect(sanitizeParam("a\nb\tc    d")).toBe("a b c d"));
  it("buildTemplateComponents body params", () => { const c = buildTemplateComponents({ to: "+1", template_key: "k", language: "en", category: "utility", params: ["A", "B"] }) as Array<{ type: string; parameters: unknown[] }>; expect(c[0]!.type).toBe("body"); expect(c[0]!.parameters.length).toBe(2); });
  it("marketing auth adds copy-code button for authentication", () => { const c = buildTemplateComponents({ to: "+1", template_key: "otp_verify", language: "en", category: "authentication", params: ["123456"] }) as Array<{ type: string }>; expect(c.some((x) => x.type === "button")).toBe(true); });
});

describe("MockWhatsAppProvider", () => {
  it("records outbox + forced failure + not-on-whatsapp", async () => {
    const m = new MockWhatsAppProvider();
    const r = await m.sendTemplate({ to: "+1", template_key: "k", language: "en", category: "utility", params: [] });
    expect(r.ok).toBe(true);
    expect(m.outbox.length).toBe(1);
    m.failNext = true;
    expect((await m.sendText("+1", "hi")).ok).toBe(false);
    m.notOnWhatsApp.add("+9");
    expect((await m.sendText("+9", "hi")).not_on_whatsapp).toBe(true);
  });
});
