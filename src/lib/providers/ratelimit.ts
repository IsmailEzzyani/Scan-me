// Rate limiting. Upstash Redis in prod; in-memory fallback for local dev/tests. (spec section 16)

import { createHash } from "node:crypto";

export interface RateLimitResult {
  success: boolean;
  remaining: number;
  reset: number; // epoch ms
}
export interface RateLimiter {
  limit(key: string, max: number, windowSeconds: number): Promise<RateLimitResult>;
}

export class InMemoryRateLimiter implements RateLimiter {
  private hits = new Map<string, number[]>();
  async limit(key: string, max: number, windowSeconds: number): Promise<RateLimitResult> {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      const reset = (arr[0] ?? now) + windowMs;
      return { success: false, remaining: 0, reset };
    }
    arr.push(now);
    this.hits.set(key, arr);
    return { success: true, remaining: max - arr.length, reset: now + windowMs };
  }
}

export class UpstashRateLimiter implements RateLimiter {
  constructor(private readonly url: string, private readonly token: string) {}
  async limit(key: string, max: number, windowSeconds: number): Promise<RateLimitResult> {
    // fixed-window counter via Upstash REST. Keep it simple/boring.
    const k = `rl:${key}`;
    const reset = Date.now() + windowSeconds * 1000;
    try {
      const incr = await this.cmd(["INCR", k]);
      const count = typeof incr === "number" ? incr : Number(incr);
      if (count === 1) await this.cmd(["PEXPIRE", k, String(windowSeconds * 1000)]);
      return { success: count <= max, remaining: Math.max(0, max - count), reset };
    } catch {
      // fail open for availability, but log-free; caller decides
      return { success: true, remaining: max, reset };
    }
  }
  private async cmd(args: (string | number)[]): Promise<unknown> {
    const res = await fetch(this.url, { method: "POST", headers: { Authorization: `Bearer ${this.token}` }, body: JSON.stringify(args) });
    const json = (await res.json()) as { result?: unknown };
    return json.result;
  }
}

/** Hash IPs for storage; never store raw PII. */
export function hashIp(ip: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}
