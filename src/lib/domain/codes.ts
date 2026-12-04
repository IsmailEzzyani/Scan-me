// Voucher + referral + token code generation. Unambiguous alphabet (no 0/O/1/I).

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0 O 1 I
export const VOUCHER_PREFIX: Record<string, string> = {
  welcome_gift: "GIFT",
  birthday: "BDAY",
  referral_reward: "REF",
  winback: "BACK",
};

export type VoucherPrefix = (typeof VOUCHER_PREFIX)[string];

// 4 + 3 groups for vouchers: GIFT-XXXX-XXX
export const VOUCHER_BODY_LENGTHS = [4, 3] as const;

/** Cryptographically random source. Injectable for deterministic tests. */
export type RandomBytes = (n: number) => Uint8Array;

const nodeRandom: RandomBytes = (n: number) => {
  // crypto.getRandomValues works in both Node and browsers; no require needed.
  const out = new Uint8Array(n);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) {
    c.getRandomValues(out);
    return out;
  }
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
};

let randomSource: RandomBytes = nodeRandom;
export function _setRandomSourceForTests(fn: RandomBytes | null): void {
  randomSource = fn ?? nodeRandom;
}

export function randomFromAlphabet(length: number, alphabet = CODE_ALPHABET): string {
  const bytes = randomSource(length);
  let out = "";
  // rejection sampling to avoid modulo bias
  const max = Math.floor(256 / alphabet.length) * alphabet.length;
  let i = 0;
  while (out.length < length) {
    let b: number;
    if (i < bytes.length) {
      b = bytes[i++]!;
    } else {
      const extra = randomSource(1);
      b = extra[0] ?? 0;
    }
    if (b >= max) continue;
    out += alphabet[b % alphabet.length];
  }
  return out;
}

export function isValidCodeChar(c: string): boolean {
  return CODE_ALPHABET.includes(c);
}

/** Generate a voucher code like GIFT-XXXX-XXX. `isTaken` checks DB uniqueness; retry on collision. */
export async function generateVoucherCode(
  type: keyof typeof VOUCHER_PREFIX | string,
  isTaken: (code: string) => boolean | Promise<boolean>,
  maxAttempts = 8,
): Promise<string> {
  const prefix = VOUCHER_PREFIX[type] ?? "GIFT";
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const a = randomFromAlphabet(VOUCHER_BODY_LENGTHS[0]);
    const b = randomFromAlphabet(VOUCHER_BODY_LENGTHS[1]);
    const code = `${prefix}-${a}-${b}`;
    if (!(await isTaken(code))) return code;
  }
  throw new Error("Could not generate a unique voucher code");
}

export function normalizeCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, "").trim();
}

/** Referral codes: short, unambiguous, no prefix. */
export function generateReferralCode(isTaken: (code: string) => boolean | Promise<boolean>, length = 7): Promise<string> {
  return (async () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomFromAlphabet(length);
      if (!(await isTaken(code))) return code;
    }
    throw new Error("Could not generate a unique referral code");
  })();
}
