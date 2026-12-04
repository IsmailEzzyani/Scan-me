import { describe, it, expect } from "vitest";
import { signTableToken, verifyTableToken, isTableTokenCurrent, type TableTokenPayload } from "./tableToken";

const SECRET = "test-secret";
const payload: TableTokenPayload = { restaurant_id: "r1", table_id: "t1", token_version: 3, issued_at: 1000 };

describe("signed table tokens (HMAC, revocable)", () => {
  it("round trip", () => { const tok = signTableToken(payload, SECRET); const v = verifyTableToken(tok, SECRET); expect(v.ok).toBe(true); if (v.ok) expect(v.payload.table_id).toBe("t1"); });
  it("bad signature rejected", () => expect(verifyTableToken(signTableToken(payload, SECRET), "wrong").ok).toBe(false));
  it("malformed rejected", () => expect(verifyTableToken("nonsense", SECRET).ok).toBe(false));
  it("tampered payload rejected", () => { const tok = signTableToken(payload, SECRET); const [, sig] = tok.split("."); const forged = Buffer.from(JSON.stringify({ ...payload, table_id: "tX" })).toString("base64url") + "." + sig; expect(verifyTableToken(forged, SECRET).ok).toBe(false); });
  it("revoked/rotated via token_version", () => {
    const v = verifyTableToken(signTableToken(payload, SECRET), SECRET);
    if (!v.ok) throw new Error();
    expect(isTableTokenCurrent(v.payload, { id: "t1", restaurant_id: "r1", token_version: 4, active: true })).toBe(false); // rotated
    expect(isTableTokenCurrent(v.payload, { id: "t1", restaurant_id: "r1", token_version: 3, active: true })).toBe(true);
  });
  it("inactive table rejected", () => { const v = verifyTableToken(signTableToken(payload, SECRET), SECRET); if (!v.ok) throw new Error(); expect(isTableTokenCurrent(v.payload, { id: "t1", restaurant_id: "r1", token_version: 3, active: false })).toBe(false); });
  it("wrong restaurant rejected", () => { const v = verifyTableToken(signTableToken(payload, SECRET), SECRET); if (!v.ok) throw new Error(); expect(isTableTokenCurrent(v.payload, { id: "t1", restaurant_id: "rX", token_version: 3, active: true })).toBe(false); });
});
