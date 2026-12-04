// Cache layer. In-memory (per-process) + optional shared Redis (Upstash). <1ms target. Read-through `cached`. (horizontal scaling + separate DB safe)
// Cache is a performance layer, NEVER source of truth; DB remains authoritative. Keys contain no PII.

import { env } from "@/lib/env";

export interface Cache {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

// ---- in-memory LRU-ish (per process). Good for one server; shared cache for multi-instance. ----
export class InMemoryCache implements Cache {
  private store = new Map<string, { value: string; expiresAt: number }>();
  async get<T>(key: string): Promise<T | null> {
    const e = this.store.get(key);
    if (!e) return null;
    if (Date.now() >= e.expiresAt) { this.store.delete(key); return null; }
    return JSON.parse(e.value) as T;
  }
  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value: JSON.stringify(value), expiresAt: Date.now() + ttlSeconds * 1000 });
  }
  async del(key: string): Promise<void> { this.store.delete(key); }
}

// ---- Upstash Redis REST (shared across instances; <1ms class). Reuses rate-limit env. ----
export class UpstashCache implements Cache {
  constructor(private readonly url: string, private readonly token: string) {}
  private async cmd(args: (string | number)[]): Promise<unknown> {
    const res = await fetch(this.url, { method: "POST", headers: { Authorization: `Bearer ${this.token}` }, body: JSON.stringify(args) });
    return ((await res.json()) as { result?: unknown }).result;
  }
  async get<T>(key: string): Promise<T | null> {
    const r = await this.cmd(["GET", `cache:${key}`]);
    if (r == null) return null;
    try { return JSON.parse(String(r)) as T; } catch { return null; }
  }
  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.cmd(["SET", `cache:${key}`, JSON.stringify(value), "EX", String(Math.max(1, ttlSeconds))]);
  }
  async del(key: string): Promise<void> { await this.cmd(["DEL", `cache:${key}`]); }
}

let _cache: Cache | null = null;
export function cache(): Cache {
  if (_cache) return _cache;
  const e = env();
  _cache = e.UPSTASH_REDIS_REST_URL && e.UPSTASH_REDIS_REST_TOKEN ? new UpstashCache(e.UPSTASH_REDIS_REST_URL, e.UPSTASH_REDIS_REST_TOKEN) : new InMemoryCache();
  return _cache;
}

/** Read-through cache. */
export async function cached<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  const c = cache();
  try { const hit = await c.get<T>(key); if (hit !== null) return hit; } catch { /* cache down -> fall through */ }
  const value = await loader();
  try { await c.set(key, value, ttlSeconds); } catch { /* */ }
  return value;
}

export async function invalidate(key: string): Promise<void> { try { await cache().del(key); } catch { /* */ } }
