// Structured logging. NO personal data. NO OTP. NO secrets. Correlation id. (spec section 3 + 16; hard rules)
// JSON lines. Use log() instead of console.* in app/job code.

const PII_KEYS = new Set(["name", "email", "phone", "phone_e164", "customer_id", "ip", "comment", "code", "otp", "bill_ref", "address", "birthday", "full_name", "token", "password", "secret"]);

export type LogLevel = "debug" | "info" | "warn" | "error";

export function sanitizeLogFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (PII_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v == null) out[k] = v;
    else out[k] = "[object]";
  }
  return out;
}

export function log(level: LogLevel, message: string, fields: Record<string, unknown> = {}): void {
  const line = { ts: new Date().toISOString(), level, msg: message, ...sanitizeLogFields(fields) };
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(line));
}

export const logger = {
  debug: (m: string, f?: Record<string, unknown>) => log("debug", m, f),
  info: (m: string, f?: Record<string, unknown>) => log("info", m, f),
  warn: (m: string, f?: Record<string, unknown>) => log("warn", m, f),
  error: (m: string, f?: Record<string, unknown>) => log("error", m, f),
};

export function correlationId(req: Request): string {
  return req.headers.get("x-correlation-id") ?? req.headers.get("x-request-id") ?? crypto.randomUUID();
}
