// Session + signed-table-token validation. Ordering requires an active session bound to a valid token. (spec section 5.1 + 16)

import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyTableToken, isTableTokenCurrent } from "@/lib/domain/tableToken";
import { env } from "@/lib/env";

export interface ValidatedSession {
  sessionId: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  locale: string;
  customerId: string | null;
}

/** Create a session from a signed table token. Invalid/revoked -> null. */
export async function createSessionFromToken(db: SupabaseClient, slug: string, token: string, locale: string, fingerprint?: string | null): Promise<ValidatedSession | null> {
  const secret = env().TABLE_TOKEN_SECRET;
  const verified = verifyTableToken(token, secret);
  if (!verified.ok) return null;

  const { data: restaurant } = await db.from("restaurants").select("id,slug").eq("slug", slug).maybeSingle();
  if (!restaurant) return null;
  if (restaurant.id !== verified.payload.restaurant_id) return null;

  const { data: table } = await db.from("tables").select("id,number,token_version,active,restaurant_id").eq("id", verified.payload.table_id).maybeSingle();
  if (!isTableTokenCurrent(verified.payload, table as never)) return null;

  const { data: session } = await db
    .from("sessions")
    .insert({ restaurant_id: restaurant.id, table_id: table!.id, locale, customer_id: null, started_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), device_fingerprint: fingerprint ?? null })
    .select("id")
    .maybeSingle();
  if (!session) return null;

  return { sessionId: session.id, restaurantId: restaurant.id, tableId: table!.id, tableNumber: String((table as { number?: number }).number ?? ""), locale, customerId: null };
}

/** Re-validate an existing session is active + still bound to a valid table token. */
export async function validateSession(db: SupabaseClient, sessionId: string): Promise<ValidatedSession | null> {
  const { data: session } = await db.from("sessions").select("*").eq("id", sessionId).maybeSingle();
  if (!session) return null;
  const { data: table } = await db.from("tables").select("id,number,token_version,active,restaurant_id").eq("id", session.table_id).maybeSingle();
  if (!table || !(table as { active?: boolean }).active) return null;
  return {
    sessionId: session.id,
    restaurantId: session.restaurant_id,
    tableId: session.table_id,
    tableNumber: String((table as { number?: number }).number ?? ""),
    locale: session.locale ?? "en",
    customerId: session.customer_id ?? null,
  };
}
