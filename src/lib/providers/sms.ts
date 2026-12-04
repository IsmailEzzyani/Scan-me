// SMS provider interface + Mock + pluggable HTTP. Fallback when WhatsApp not on/ delivery fails. (spec section 3, 8)

export interface SmsMessage {
  to: string; // E.164
  body: string;
}
export interface SmsResult {
  ok: boolean;
  provider_message_id?: string;
  error?: string;
}
export interface SmsProvider {
  readonly name: string;
  send(msg: SmsMessage): Promise<SmsResult>;
}

export class MockSmsProvider implements SmsProvider {
  readonly name = "mock";
  public outbox: SmsMessage[] = [];
  async send(msg: SmsMessage): Promise<SmsResult> {
    this.outbox.push({ ...msg });
    return { ok: true, provider_message_id: `mock-sms-${this.outbox.length}` };
  }
}

/** Generic HTTP SMS provider; exact vendor wired via env. */
export class HttpSmsProvider implements SmsProvider {
  readonly name = "http";
  constructor(private readonly apiKey: string, private readonly endpoint: string) {}
  async send(msg: SmsMessage): Promise<SmsResult> {
    try {
      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ to: msg.to, body: msg.body }),
      });
      if (!res.ok) return { ok: false, error: `sms_${res.status}` };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "network_error" };
    }
  }
}
