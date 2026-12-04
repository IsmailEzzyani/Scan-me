import { describe, it, expect } from "vitest";
import { generateOtp, hashOtp, verifyOtpHash, verifyOtp, canResendOtp, type OtpRecord } from "./otp";

describe("OTP", () => {
  it("generateOtp length + digits", () => { const c = generateOtp(6); expect(c.length).toBe(6); expect(/^\d{6}$/.test(c)).toBe(true); });
  it("hash + verify round trip; never stores plaintext", () => {
    const hash = hashOtp("123456", "pepper", "salt");
    expect(hash).not.toContain("123456");
    expect(verifyOtpHash("123456", hash, "pepper", "salt")).toBe(true);
    expect(verifyOtpHash("000000", hash, "pepper", "salt")).toBe(false);
  });

  const rec = (over: Partial<OtpRecord> = {}): OtpRecord => ({
    code_hash: hashOtp("123456", "pepper", "salt"), salt: "salt", expires_at: new Date(Date.now() + 300_000).toISOString(),
    attempts: 0, max_attempts: 3, consumed_at: null, created_at: new Date().toISOString(), ...over,
  });

  it("ok", () => expect(verifyOtp(rec(), "123456", "pepper").ok).toBe(true));
  it("invalid", () => expect(verifyOtp(rec(), "000000", "pepper").ok).toBe(false));
  it("expired", () => expect(verifyOtp(rec({ expires_at: new Date(Date.now() - 1000).toISOString() }), "123456", "pepper").ok).toBe(false));
  it("max attempts", () => expect(verifyOtp(rec({ attempts: 3 }), "123456", "pepper").ok).toBe(false));
  it("consumed", () => expect(verifyOtp(rec({ consumed_at: new Date().toISOString() }), "123456", "pepper").ok).toBe(false));
  it("not found", () => expect(verifyOtp(null, "123456", "pepper").ok).toBe(false));
  it("resend cooldown", () => { expect(canResendOtp(null, 30)).toBe(true); expect(canResendOtp(new Date(Date.now() - 10_000), 30)).toBe(false); expect(canResendOtp(new Date(Date.now() - 31_000), 30)).toBe(true); });
});
