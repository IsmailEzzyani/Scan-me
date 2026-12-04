// Staff auth: PIN login OR Supabase Auth. role staff|admin. (spec section 13 + 16)

import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

export type StaffRole = "staff" | "admin";
export interface StaffPrincipal {
  id: string;
  name: string;
  role: StaffRole;
  restaurant_id: string;
}

export function hashPin(pin: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${pin}`).digest("hex");
}

export function signStaffToken(p: StaffPrincipal, secret = env().SESSION_SECRET, ttlSeconds = 60 * 60 * 12): string {
  const payload = { ...p, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyStaffToken(token: string, secret = env().SESSION_SECRET): StaffPrincipal | null {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = createHmac("sha256", secret).update(body!).digest("base64url");
  const a = Buffer.from(sig!);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload: StaffPrincipal & { exp: number };
  try {
    payload = JSON.parse(Buffer.from(body!, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (Math.floor(Date.now() / 1000) >= payload.exp) return null;
  return { id: payload.id, name: payload.name, role: payload.role, restaurant_id: payload.restaurant_id };
}

/** PIN login against staff_users.pin_hash. Returns principal or null. */
export async function loginWithPin(db: SupabaseClient, name: string, pin: string): Promise<StaffPrincipal | null> {
  const { data } = await db.from("staff_users").select("*").eq("name", name).eq("active", true).maybeSingle();
  if (!data) return null;
  const salt = (data as { pin_salt?: string }).pin_salt ?? "";
  const stored = (data as { pin_hash?: string }).pin_hash ?? "";
  const computed = hashPin(pin, salt);
  const a = Buffer.from(computed);
  const b = Buffer.from(stored);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { id: data.id, name: data.name, role: data.role, restaurant_id: data.restaurant_id };
}

/** Extract staff principal from request. Signed token (PIN flow) takes precedence; Supabase Auth supported. */
export async function requireStaff(req: Request, db: SupabaseClient, minRole: StaffRole = "staff"): Promise<StaffPrincipal | null> {
  const authz = req.headers.get("authorization") ?? "";
  const token = authz.startsWith("Bearer ") ? authz.slice(7) : "";

  // 1. our signed staff token
  const p = verifyStaffToken(token);
  if (p && roleRank(p.role) >= roleRank(minRole)) return p;

  // 2. Supabase Auth access token -> look up staff_users by auth_user_id
  if (token) {
    try {
      const { data: userRes } = await db.auth.getUser(token);
      const uid = userRes?.user?.id;
      if (uid) {
        const { data } = await db.from("staff_users").select("*").eq("auth_user_id", uid).eq("active", true).maybeSingle();
        if (data && roleRank(data.role) >= roleRank(minRole)) return { id: data.id, name: data.name, role: data.role, restaurant_id: data.restaurant_id };
      }
    } catch {
      /* fall through */
    }
  }
  return null;
}

function roleRank(role: StaffRole): number {
  return role === "admin" ? 2 : 1;
}
