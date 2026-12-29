import { describe, expect, it } from "vitest";
import {
  checkAdminPassword, createTotpSecret, decryptTotpSecret, encryptTotpSecret, hashAdminPassword, mfaKeyFromEnv,
  newPlatformSessionToken, normalizedAdminSubject, platformOrigin, platformSessionHash, validAdminPassword,
  verifiedTotpStep, verifyProvisioningCode,
} from "../../src/lib/saas/admin-auth-crypto";

// RFC 6238 test seed and time; last six digits of standard eight-digit result.
const RFC_SEED = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const RFC_BYTES = Buffer.from("12345678901234567890");
const KEY = Buffer.alloc(32, 7);

describe("platform admin cryptography", () => {
  it("normalizes an explicit separate platform identity", () => {
    expect(normalizedAdminSubject(" Admin.ONE@EXAMPLE.TEST ")).toBe("admin.one@example.test");
    for (const invalid of [null, "", "x", "name space", "<admin>", "x".repeat(121)]) expect(normalizedAdminSubject(invalid)).toBeNull();
  });
  it("uses an independent strong salted password hash and consistent checks", async () => {
    const password = "A synthetic passphrase 728!";
    const a = await hashAdminPassword(password);
    const b = await hashAdminPassword(password);
    expect(a).not.toEqual(b);
    expect(a).not.toContain(password);
    await expect(checkAdminPassword(password, a)).resolves.toBe(true);
    await expect(checkAdminPassword(password + "x", a)).resolves.toBe(false);
    await expect(checkAdminPassword(password, null)).resolves.toBe(false);
    await expect(checkAdminPassword(password, "invalid-format")).resolves.toBe(false);
    expect(validAdminPassword("short")).toBe(false);
    expect(validAdminPassword("€".repeat(200))).toBe(false);
  });
  it("verifies RFC TOTP, handles one-step drift, rejects replay and malformed input", () => {
    const now = new Date(59_000);
    expect(verifyProvisioningCode(RFC_SEED, "287082", now)).toBe(BigInt(1));
    expect(verifiedTotpStep(RFC_BYTES, "287082", new Date(30_000), null)).toBe(BigInt(1));
    expect(verifiedTotpStep(RFC_BYTES, "287082", new Date(60_000), null)).toBe(BigInt(1));
    expect(verifiedTotpStep(RFC_BYTES, "287082", new Date(90_000), null)).toBeNull();
    expect(verifiedTotpStep(RFC_BYTES, "287082", now, BigInt(1))).toBeNull();
    for (const invalid of ["28708", "2870822", "abc123", "287 082", 287082]) expect(verifiedTotpStep(RFC_BYTES, invalid, now, null)).toBeNull();
    expect(verifiedTotpStep(RFC_BYTES, "287082", new Date(NaN), null)).toBeNull();
  });
  it("encrypts authenticator secrets with identity-bound authentication; tampering fails", () => {
    const encrypted = encryptTotpSecret(RFC_SEED, "test-admin", KEY);
    expect(encrypted).not.toContain(RFC_SEED);
    expect(encrypted).not.toEqual(encryptTotpSecret(RFC_SEED, "test-admin", KEY));
    expect(decryptTotpSecret(encrypted, "test-admin", KEY)).toEqual(RFC_BYTES);
    expect(() => decryptTotpSecret(encrypted, "other-admin", KEY)).toThrow();
    expect(() => decryptTotpSecret(encrypted, "test-admin", Buffer.alloc(32, 1))).toThrow();
    expect(() => decryptTotpSecret(encrypted.slice(0, -2) + (encrypted.endsWith("00") ? "01" : "00"), "test-admin", KEY)).toThrow();
    expect(createTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(createTotpSecret()).not.toEqual(createTotpSecret());
  });
  it("requires a canonical 256-bit base64 key and an exact secure origin", () => {
    expect(mfaKeyFromEnv(KEY.toString("base64"))).toEqual(KEY);
    expect(mfaKeyFromEnv(KEY.toString("base64").slice(0, -1))).toBeNull();
    expect(mfaKeyFromEnv("bad")).toBeNull();
    expect(platformOrigin("https://admin.example.test", true)).toBe("https://admin.example.test");
    expect(platformOrigin("http://localhost:3000", false)).toBe("http://localhost:3000");
    for (const invalid of ["http://localhost:3000", "https://admin.example.test/", "https://admin.example.test/path", "https://user:pass@admin.example.test", "http://admin.example.test", "https://admin.example.test?x=1"]) expect(platformOrigin(invalid, true)).toBeNull();
    expect(platformOrigin("http://admin.example.test", false)).toBeNull();
  });
  it("generates high-entropy independent opaque session tokens and stores only a scoped hash", () => {
    const token = newPlatformSessionToken();
    expect(token).toHaveLength(43);
    expect(token).not.toEqual(newPlatformSessionToken());
    expect(platformSessionHash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(platformSessionHash(token)).not.toContain(token);
    expect(platformSessionHash("tenant-session-token")).toBeNull();
    expect(platformSessionHash(undefined)).toBeNull();
  });
});
