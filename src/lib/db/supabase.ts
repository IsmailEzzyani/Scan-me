// Supabase clients. service_role used server-side ONLY (never shipped to client). (spec section 14, 16)

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

let _admin: SupabaseClient | null = null;

/** Server-only service-role client. Bypasses RLS; use in server routes/jobs with explicit checks. */
export function adminClient(): SupabaseClient {
  if (_admin) return _admin;
  const e = env();
  if (!e.SUPABASE_URL || !e.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Supabase not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  }
  _admin = createClient(e.SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return _admin;
}

let _readReplica: SupabaseClient | null = null;
/**
 * Read-replica client for READ-ONLY queries (menu, analytics, reporting) to offload the primary. (replicas)
 * Falls back to primary if no replica configured. NEVER write through this.
 */
export function readReplicaClient(): SupabaseClient {
  if (_readReplica) return _readReplica;
  const e = env();
  const url = process.env.SUPABASE_READ_REPLICA_URL ?? e.SUPABASE_URL;
  const key = e.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase not configured");
  _readReplica = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _readReplica;
}

/** Anonymous client for Supabase Auth (staff login) + realtime; RLS still applies. */
export function anonClient(): SupabaseClient {
  const e = env();
  if (!e.SUPABASE_URL || !e.SUPABASE_ANON_KEY) throw new Error("Supabase not configured");
  return createClient(e.SUPABASE_URL, e.SUPABASE_ANON_KEY);
}
