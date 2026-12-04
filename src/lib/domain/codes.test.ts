import { describe, it, expect, beforeEach } from "vitest";
import { generateVoucherCode, randomFromAlphabet, CODE_ALPHABET, VOUCHER_PREFIX, _setRandomSourceForTests, normalizeCodeInput, generateReferralCode } from "./codes";

beforeEach(() => _setRandomSourceForTests(null));

describe("code generation", () => {
  it("alphabet excludes ambiguous 0/O/1/I", () => {
    for (const c of ["0", "O", "1", "I"]) expect(CODE_ALPHABET.includes(c)).toBe(false);
  });

  it("prefixes per type", () => {
    expect(VOUCHER_PREFIX.welcome_gift).toBe("GIFT");
    expect(VOUCHER_PREFIX.birthday).toBe("BDAY");
    expect(VOUCHER_PREFIX.referral_reward).toBe("REF");
    expect(VOUCHER_PREFIX.winback).toBe("BACK");
  });

  it("randomFromAlphabet only emits alphabet chars and exact length", () => {
    const s = randomFromAlphabet(50);
    expect(s.length).toBe(50);
    for (const c of s) expect(CODE_ALPHABET.includes(c)).toBe(true);
  });

  it("deterministic source produces stable output", () => {
    _setRandomSourceForTests((n) => new Uint8Array(n).fill(0));
    const a = randomFromAlphabet(4);
    expect(a).toBe(CODE_ALPHABET[0]!.repeat(4));
  });

  it("generateVoucherCode format GIFT-XXXX-XXX", async () => {
    const code = await generateVoucherCode("welcome_gift", () => false);
    expect(code).toMatch(/^GIFT-[A-Z2-9]{4}-[A-Z2-9]{3}$/);
  });

  it("retries on collision", async () => {
    let calls = 0;
    const taken = new Set<string>();
    const code = await generateVoucherCode("birthday", (c) => {
      calls++;
      if (calls === 1) { taken.add(c); return true; }
      return taken.has(c);
    });
    expect(code.startsWith("BDAY-")).toBe(true);
    expect(calls).toBeGreaterThan(1);
  });

  it("normalizeCodeInput uppercases + strips spaces", () => {
    expect(normalizeCodeInput(" gift-ab12-cd3 ")).toBe("GIFT-AB12-CD3");
  });

  it("generateReferralCode unique + alphabet", async () => {
    const code = await generateReferralCode(() => false, 7);
    expect(code.length).toBe(7);
    for (const c of code) expect(CODE_ALPHABET.includes(c)).toBe(true);
  });
});
