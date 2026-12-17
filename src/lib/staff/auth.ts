// Staff auth: PIN login OR Supabase Auth. Supports 6 granular roles + secure cookie.

import { createHmac, timingSafeEqual, createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { hasPermission, normalizeStaffRole, type Permission, type StaffRole } from "./permissions";

export type { StaffRole, Permission };
export { hasPermission, normalizeStaffRole };

export const STAFF_COOKIE_NAME = "tg_staff_session";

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
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload: Omit<StaffPrincipal, "role"> & { role: string; exp: number };
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (Math.floor(Date.now() / 1000) >= payload.exp) return null;
  const role = normalizeStaffRole(payload.role);
  if (!role) return null;
  return { id: payload.id, name: payload.name, role, restaurant_id: payload.restaurant_id };
}

export const DEMO_PIN_HASHES = new Set([
  hashPin("1234", "staffsalt"),
  hashPin("admin1234", "adminsalt"),
]);

/** Boot/auth guard: refuse to operate in production if demo staff users exist. */
export async function assertNoDemoUsersInProd(db: SupabaseClient): Promise<void> {
  if (process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_CREDENTIALS === "true") return;
  const { data } = await db.from("staff_users").select("id,pin_hash").eq("active", true);
  for (const row of data ?? []) {
    const hash = (row as { pin_hash?: string }).pin_hash ?? "";
    if (DEMO_PIN_HASHES.has(hash)) {
      throw new Error("Refusing to boot in production while demo staff credentials (Staff/1234 or Admin/admin1234) exist");
    }
  }
}

/** PIN login against staff_users.pin_hash. Refuses demo PINs in production unless ALLOW_DEMO_CREDENTIALS=true. */
export async function loginWithPin(db: SupabaseClient, name: string, pin: string): Promise<StaffPrincipal | null> {
  const { data } = await db.from("staff_users").select("*").eq("name", name).eq("active", true).maybeSingle();
  if (!data) return null;
  const salt = (data as { pin_salt?: string }).pin_salt ?? "";
  const stored = (data as { pin_hash?: string }).pin_hash ?? "";
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_CREDENTIALS !== "true" && DEMO_PIN_HASHES.has(stored)) {
    throw new Error("Refusing demo staff credentials in production");
  }
  const computed = hashPin(pin, salt);
  const a = Buffer.from(computed);
  const b = Buffer.from(stored);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const role = normalizeStaffRole(data.role) ?? "waiter";
  return { id: data.id, name: data.name, role, restaurant_id: data.restaurant_id };
}

function extractToken(req: Request): string {
  const authz = req.headers.get("authorization") ?? "";
  if (authz.startsWith("Bearer ")) return authz.slice(7);
  const cookie = req.headers.get("cookie") ?? "";
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${STAFF_COOKIE_NAME}=([^;]+)`));
  return m ? decodeURIComponent(m[1]!) : "";
}

async function resolvePrincipal(req: Request, db: SupabaseClient): Promise<StaffPrincipal | null> {
  const token = extractToken(req);
  if (!token) return null;

  const p = verifyStaffToken(token);
  if (p) return p;

  try {
    const { data: userRes } = await db.auth.getUser(token);
    const uid = userRes?.user?.id;
    if (uid) {
      const { data } = await db.from("staff_users").select("*").eq("auth_user_id", uid).eq("active", true).maybeSingle();
      const role = normalizeStaffRole(data?.role);
      if (data && role) return { id: data.id, name: data.name, role, restaurant_id: data.restaurant_id };
    }
  } catch {
    /* fall through */
  }
  return null;
}

/** Legacy-compatible role check: minRole 'staff' = any valid staff; 'admin' = owner|manager. */
export async function requireStaff(req: Request, db: SupabaseClient, minRole: "staff" | "admin" | StaffRole = "staff"): Promise<StaffPrincipal | null> {
  const p = await resolvePrincipal(req, db);
  if (!p) return null;
  if (minRole === "staff") return p;
  if (minRole === "admin") return p.role === "owner" || p.role === "manager" ? p : null;
  if (minRole === "owner") return p.role === "owner" ? p : null;
  return p.role === minRole || p.role === "owner" || p.role === "manager" ? p : null;
}

export async function requirePermission(
  req: Request,
  db: SupabaseClient,
  perm: Permission,
): Promise<{ ok: true; principal: StaffPrincipal } | { ok: false; status: 401 | 403 }> {
  const p = await resolvePrincipal(req, db);
  if (!p) return { ok: false, status: 401 };
  if (!hasPermission(p.role, perm)) return { ok: false, status: 403 };
  return { ok: true, principal: p };
}
