// OTP: hashed, short-lived, attempt-limited. Never logged. (spec section 16)

import { createHash, randomInt, timingSafeEqual } from "node:crypto";

export function generateOtp(length = 6): string {
  // cryptographically secure digits
  let code = "";
  for (let i = 0; i < length; i++) code += randomInt(0, 10).toString();
  return code;
}

export function hashOtp(code: string, pepper: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${code.trim()}:${pepper}`).digest("hex");
}

export function verifyOtpHash(code: string, storedHash: string, pepper: string, salt: string): boolean {
  const computed = hashOtp(code, pepper, salt);
  const a = Buffer.from(computed);
  const b = Buffer.from(storedHash);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface OtpRecord {
  code_hash: string;
  salt: string;
  expires_at: string; // ISO UTC
  attempts: number;
  max_attempts: number;
  consumed_at: string | null;
  created_at: string; // ISO UTC for resend cooldown
}

export type OtpVerifyResult = { ok: true } | { ok: false; reason: "expired" | "max_attempts" | "invalid" | "consumed" | "not_found" };

export function verifyOtp(record: OtpRecord | null, code: string, pepper: string, now = new Date()): OtpVerifyResult {
  if (!record) return { ok: false, reason: "not_found" };
  if (record.consumed_at) return { ok: false, reason: "consumed" };
  if (record.attempts >= record.max_attempts) return { ok: false, reason: "max_attempts" };
  if (now.getTime() >= new Date(record.expires_at).getTime()) return { ok: false, reason: "expired" };
  if (!verifyOtpHash(code.trim(), record.code_hash, pepper, record.salt)) return { ok: false, reason: "invalid" };
  return { ok: true };
}

export function canResendOtp(lastSentAt: Date | null, cooldownSeconds: number, now = new Date()): boolean {
  if (!lastSentAt) return true;
  return (now.getTime() - lastSentAt.getTime()) / 1000 >= cooldownSeconds;
}
