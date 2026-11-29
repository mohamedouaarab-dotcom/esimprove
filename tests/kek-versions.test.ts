import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { activationKekCandidates } from "@/lib/config";

const saved: Record<string, string | undefined> = {};
const NAMES = ["ACTIVATION_KEK_V1", "ACTIVATION_KEK_V2", "ACTIVATION_KEK_V3", "ACTIVATION_KEK_ACTIVE_VERSION"];
const keyA = randomBytes(32);
const keyB = randomBytes(32);

beforeEach(() => {
  for (const n of NAMES) saved[n] = process.env[n];
  process.env.ACTIVATION_KEK_V1 = keyA.toString("base64");
  process.env.ACTIVATION_KEK_V2 = keyB.toString("base64");
  delete process.env.ACTIVATION_KEK_V3;
  process.env.ACTIVATION_KEK_ACTIVE_VERSION = "1";
});
afterEach(() => {
  for (const n of NAMES) {
    if (saved[n] === undefined) delete process.env[n];
    else process.env[n] = saved[n];
  }
});

describe("versioned activation keys", () => {
  it("still encrypts with ACTIVATION_KEK_V1 and the active version label", () => {
    const enc = encryptSecret("SECRET-ONE");
    expect(enc.keyVersion).toBe(1);
    expect(decryptSecret(enc, keyA)).toBe("SECRET-ONE");
    expect(() => decryptSecret(enc, keyB)).toThrow();
  });

  it("decrypts a version-2 payload with ACTIVATION_KEK_V2 while V1 stays unchanged", () => {
    const v2 = encryptSecret("SECRET-TWO", keyB, 2);
    expect(decryptSecret(v2)).toBe("SECRET-TWO");
    expect(decryptSecret(encryptSecret("SECRET-V1"))).toBe("SECRET-V1");
  });

  it("falls back to other configured keys when the recorded version is wrong", () => {
    const mislabeled = encryptSecret("SECRET-X", keyA, 2);
    expect(decryptSecret(mislabeled)).toBe("SECRET-X");
  });

  it("fails (never returns wrong data) when no configured key fits", () => {
    const foreign = encryptSecret("SECRET-Y", randomBytes(32), 1);
    expect(() => decryptSecret(foreign)).toThrow();
  });

  it("orders candidates: recorded version first, then V1, without duplicates", () => {
    const c = activationKekCandidates(2);
    expect(c[0]!.equals(keyB)).toBe(true);
    expect(c[1]!.equals(keyA)).toBe(true);
    expect(c).toHaveLength(2);
    process.env.ACTIVATION_KEK_V2 = keyA.toString("base64");
    expect(activationKekCandidates(2)).toHaveLength(1);
  });

  it("refuses an invalid additional key instead of silently ignoring it", () => {
    process.env.ACTIVATION_KEK_V3 = "too-short";
    expect(() => activationKekCandidates(1)).toThrow(/ACTIVATION_KEK_V3/);
  });
});
