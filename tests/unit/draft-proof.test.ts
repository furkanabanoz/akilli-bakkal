import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { createDraftProofToken, verifyDraftProofToken } from "../../src/lib/smart-assistant/draft-proof-core";

const key = "test-only-key-".repeat(4);
const actor = { storeId: "store1", userId: "user1" };
const supplier = "supplier1";
const now = 1800000000000;
const lines = JSON.stringify([{ productId: "product1", quantity: "5" }]);
const create = () => createDraftProofToken(key, actor, supplier, lines, now)!;
const verify = (token: unknown, time = now) =>
  verifyDraftProofToken(key, token, actor, supplier, time);

describe("Assistant draft proof V2", () => {
  it("verifies valid signed lines", () => {
    expect(verify(create())?.lines).toEqual(JSON.parse(lines));
  });

  it("creates unique proof identities", () => {
    expect(verify(create())?.proofId).not.toBe(verify(create())?.proofId);
  });

  it("rejects missing and short keys", () => {
    for (const secret of [undefined, "", "short"]) {
      expect(createDraftProofToken(secret, actor, supplier, lines, now)).toBeNull();
      expect(verifyDraftProofToken(secret, create(), actor, supplier, now)).toBeNull();
    }
  });

  it("rejects a different store", () => {
    expect(verifyDraftProofToken(key, create(), { ...actor, storeId: "other" }, supplier, now)).toBeNull();
  });

  it("rejects a different user", () => {
    expect(verifyDraftProofToken(key, create(), { ...actor, userId: "other" }, supplier, now)).toBeNull();
  });

  it("rejects a different supplier", () => {
    expect(verifyDraftProofToken(key, create(), actor, "other", now)).toBeNull();
  });

  it("rejects expired tokens", () => {
    expect(verify(create(), now + 30 * 60_000)).toBeNull();
  });

  it("rejects excessive future issue times", () => {
    expect(verify(create(), now - 60_001)).toBeNull();
  });

  it("rejects tampered payloads", () => {
    const token = create();
    expect(verify((token[0] === "A" ? "B" : "A") + token.slice(1))).toBeNull();
  });

  it("rejects malformed tokens", () => {
    for (const token of [null, "", "invalid", "x".repeat(3001)]) {
      expect(verify(token)).toBeNull();
    }
  });

  it("rejects invalid proposal lines", () => {
    expect(createDraftProofToken(key, actor, supplier, "[]", now)).toBeNull();
  });

  it("rejects legacy V1 signatures", () => {
    const body = Buffer.from(JSON.stringify({
      ...actor, supplier, lines, expiresAt: now + 1800000,
    })).toString("base64url");
    const signature = createHmac("sha256", key)
      .update("smart-assistant-draft:v1:").update(body).digest("base64url");
    expect(verify(`${body}.${signature}`)).toBeNull();
  });
});


describe("Assistant draft proof security boundaries", () => {
  it("does not allow extra actor properties to override signed identity fields", () => {
    const extended = { ...actor, version: 1, proofId: "invalid" };
    const token = createDraftProofToken(key, extended, supplier, lines, now);
    expect(verify(token)?.lines).toEqual(JSON.parse(lines));
  });

  it("rejects a signature from a different key", () => {
    expect(verifyDraftProofToken("other-key-".repeat(4), create(), actor, supplier, now)).toBeNull();
  });

  it("rejects duplicate product lines", () => {
    const duplicate = JSON.stringify([{ productId: "product1", quantity: "1" }, { productId: "product1", quantity: "2" }]);
    expect(createDraftProofToken(key, actor, supplier, duplicate, now)).toBeNull();
  });

  it("accepts the last millisecond before expiration", () => {
    expect(verify(create(), now + 30 * 60_000 - 1)).not.toBeNull();
  });
});
