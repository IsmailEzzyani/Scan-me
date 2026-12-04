// WhatsApp Business provider interface + Mock + Cloud API. (spec section 3, 8, 9, 10, 16)

import { createHmac, timingSafeEqual } from "node:crypto";
import type { Locale } from "@/lib/domain/types";

export type MessageCategory = "authentication" | "utility" | "marketing";

export interface TemplateMessage {
  to: string; // E.164 or group id
  template_key: string;
  language: Locale;
  category: MessageCategory;
  params: string[]; // positional {{1}}.. params, NO line breaks inside a variable
  /** one link + optional stop button handled by template; keep param-safe */
  buttonPayloads?: string[];
}

export interface SendResult {
  ok: boolean;
  provider_message_id?: string;
  error?: string;
  /** provider signals recipient not on WhatsApp -> SMS fallback */
  not_on_whatsapp?: boolean;
}

export interface WhatsAppProvider {
  readonly name: string;
  sendTemplate(msg: TemplateMessage): Promise<SendResult>;
  sendText(to: string, body: string): Promise<SendResult>;
}

// ---------- Mock provider (dev + tests). Records an outbox. ----------
export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly name = "mock";
  public outbox: Array<TemplateMessage | { to: string; body: string; kind: "text" }> = [];
  public failNext = false;
  public notOnWhatsApp = new Set<string>();

  async sendTemplate(msg: TemplateMessage): Promise<SendResult> {
    if (this.failNext) {
      this.failNext = false;
      return { ok: false, error: "mock_forced_failure" };
    }
    if (this.notOnWhatsApp.has(msg.to)) return { ok: false, error: "not_on_whatsapp", not_on_whatsapp: true };
    this.outbox.push({ ...msg });
    return { ok: true, provider_message_id: `mock-wa-${this.outbox.length}` };
  }
  async sendText(to: string, body: string): Promise<SendResult> {
    if (this.failNext) { this.failNext = false; return { ok: false, error: "mock_forced_failure" }; }
    if (this.notOnWhatsApp.has(to)) return { ok: false, error: "not_on_whatsapp", not_on_whatsapp: true };
    this.outbox.push({ to, body, kind: "text" });
    return { ok: true, provider_message_id: `mock-wa-${this.outbox.length}` };
  }
  /** test helper: simulate inbound staff/friend message */
  static inbound(from: string, body: string): { from: string; body: string } {
    return { from, body };
  }
}

// ---------- WhatsApp Business Cloud API ----------
export class CloudWhatsAppProvider implements WhatsAppProvider {
  readonly name = "cloud";
  constructor(
    private readonly phoneNumberId: string,
    private readonly accessToken: string,
    private readonly apiVersion = "v21.0",
  ) {}

  async sendTemplate(msg: TemplateMessage): Promise<SendResult> {
    const url = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`;
    const body = {
      messaging_product: "whatsapp",
      to: msg.to.replace(/[^\d]/g, ""),
      type: "template",
      template: {
        name: msg.template_key,
        language: { code: whatsappLangCode(msg.language) },
        components: buildTemplateComponents(msg),
      },
    };
    return this.post(url, body);
  }

  async sendText(to: string, body: string): Promise<SendResult> {
    const url = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`;
    return this.post(url, { messaging_product: "whatsapp", to: to.replace(/[^\d]/g, ""), type: "text", text: { body } });
  }

  private async post(url: string, body: unknown): Promise<SendResult> {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const errCode = (json.error as { code?: number } | undefined)?.code;
        return { ok: false, error: `wa_${res.status}`, not_on_whatsapp: errCode === 131026 || errCode === 131047 };
      }
      const id = (json.messages as { id?: string }[] | undefined)?.[0]?.id;
      return { ok: true, provider_message_id: id };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "network_error" };
    }
  }
}

/** WhatsApp template language codes: en / ar / fr (spec 4: one approved version per language). */
export function whatsappLangCode(locale: Locale): string {
  return locale;
}

export function buildTemplateComponents(msg: TemplateMessage): unknown[] {
  const params = msg.params.map((p) => ({ type: "text", text: sanitizeParam(p) }));
  const components: unknown[] = [];
  if (params.length > 0) components.push({ type: "body", parameters: params });
  // authentication templates carry the code in body + a copy-code button (current WhatsApp rules)
  if (msg.category === "authentication") {
    components.push({ type: "button", sub_type: "url", index: 0, parameters: params.slice(0, 1) });
  }
  if (msg.buttonPayloads && msg.buttonPayloads.length > 0) {
    msg.buttonPayloads.forEach((payload, index) => components.push({ type: "button", sub_type: "quick_reply", index, parameters: [{ type: "payload", payload }] }));
  }
  return components;
}

/** WhatsApp variables cannot contain newlines/tabs or 4+ consecutive spaces. Collapse whitespace. */
export function sanitizeParam(p: string): string {
  return p.replace(/\s+/g, " ").trim();
}

// ---------- Webhook signature (X-Hub-Signature-256) ----------
export function verifyWhatsAppSignature(rawBody: string, signatureHeader: string | null, appSecret: string): boolean {
  if (!signatureHeader || !appSecret) return false;
  const provided = signatureHeader.startsWith("sha256=") ? signatureHeader.slice(7) : signatureHeader;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(provided, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// ---------- Webhook GET verification ----------
export function verifyWebhookChallenge(query: URLSearchParams, verifyToken: string): { ok: true; challenge: string } | { ok: false } {
  const mode = query.get("hub.mode");
  const token = query.get("hub.verify_token");
  const challenge = query.get("hub.challenge");
  if (mode === "subscribe" && token === verifyToken && challenge != null) return { ok: true, challenge };
  return { ok: false };
}
