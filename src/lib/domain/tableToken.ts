// Signed table tokens (HMAC), revocable/rotatable per table via token_version. (spec section 16)

import { createHmac, timingSafeEqual } from "node:crypto";

export interface TableTokenPayload {
  restaurant_id: string;
  table_id: string;
  token_version: number;
  // no expiry required; revocation via token_version bump. keep a issued_at for audit.
  issued_at: number;
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString("base64url");
}

export function signTableToken(payload: TableTokenPayload, secret: string): string {
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export type TableTokenVerify =
  | { ok: true; payload: TableTokenPayload }
  | { ok: false; reason: "malformed" | "bad_signature" };

export function verifyTableToken(token: string, secret: string): TableTokenVerify {
  if (!token || !token.includes(".")) return { ok: false, reason: "malformed" };
  const [body, sig] = token.split(".");
  if (!body || !sig) return { ok: false, reason: "malformed" };
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "bad_signature" };
  let payload: TableTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TableTokenPayload;
  } catch {
    return { ok: false, reason: "malformed" };
  }
  return { ok: true, payload };
}

/** Check a verified token against current table state (active + matching token_version). */
export function isTableTokenCurrent(
  payload: TableTokenPayload,
  table: { id: string; restaurant_id: string; token_version: number; active: boolean } | null,
): boolean {
  if (!table) return false;
  if (!table.active) return false;
  if (table.id !== payload.table_id) return false;
  if (table.restaurant_id !== payload.restaurant_id) return false;
  if (table.token_version !== payload.token_version) return false; // revoked/rotated
  return true;
}
