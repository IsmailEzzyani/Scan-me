// Email provider (Resend) + Mock. Used for gift code delivery, feedback inbox, etc. (spec section 3, 5.4)

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
}
export interface EmailResult {
  ok: boolean;
  id?: string;
  error?: string;
}
export interface EmailProvider {
  readonly name: string;
  send(msg: EmailMessage): Promise<EmailResult>;
}

export class MockEmailProvider implements EmailProvider {
  readonly name = "mock";
  public outbox: EmailMessage[] = [];
  async send(msg: EmailMessage): Promise<EmailResult> {
    this.outbox.push({ ...msg });
    return { ok: true, id: `mock-email-${this.outbox.length}` };
  }
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  constructor(private readonly apiKey: string, private readonly from: string) {}
  async send(msg: EmailMessage): Promise<EmailResult> {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: this.from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text }),
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string };
      if (!res.ok) return { ok: false, error: `resend_${res.status}` };
      return { ok: true, id: json.id };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "network_error" };
    }
  }
}
