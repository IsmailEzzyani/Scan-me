import { describe, it, expect } from "vitest";
import { signWalletLink, verifyWalletLink, isWalletTokenCurrent } from "./walletLink";

const SECRET = "test-secret-that-is-at-least-32-bytes-long";

describe("wallet magic links", () => {
  it("verifies valid link and rejects expired or bad signature", () => {
    const now = 1_700_000_000_000;
    const tok = signWalletLink("c1", "r1", SECRET, 60, now, 1);
    const ok = verifyWalletLink(tok, SECRET, now + 10_000);
    expect(ok.ok).toBe(true);
    expect(verifyWalletLink(tok, "wrong-secret", now).ok).toBe(false);
    expect(verifyWalletLink(tok, SECRET, now + 61_000)).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects revoked or deleted customer tokens server-side", () => {
    const tok = signWalletLink("c1", "r1", SECRET, 60, 1_700_000_000_000, 1);
    const v = verifyWalletLink(tok, SECRET, 1_700_000_001_000);
    if (!v.ok) throw new Error("expected valid signature");
    expect(isWalletTokenCurrent(v.payload, { id: "c1", restaurant_id: "r1", wallet_token_version: 1, deleted_at: null })).toBe(true);
    expect(isWalletTokenCurrent(v.payload, { id: "c1", restaurant_id: "r1", wallet_token_version: 2, deleted_at: null })).toBe(false);
    expect(isWalletTokenCurrent(v.payload, { id: "c1", restaurant_id: "r1", wallet_token_version: 1, deleted_at: "2026-01-01T00:00:00Z" })).toBe(false);
  });
});
