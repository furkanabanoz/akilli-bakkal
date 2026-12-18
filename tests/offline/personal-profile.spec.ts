import { randomBytes, generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { build } from "esbuild";
import { expect, test } from "@playwright/test";

test("personal PIN vault is encrypted, rate limited, scoped and expires without deleting the old queue", async ({ page, context }) => {
  const bundle = await build({ entryPoints: ["tests/offline/browser-entry.ts"], bundle: true,
    write: false, platform: "browser", format: "iife", globalName: "OfflineTest" });
  await context.route("http://localhost:3199/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html></html>" }));
  await page.goto("http://localhost:3199");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.clock.install();
  const issuer = generateKeyPairSync("ed25519");
  const signing = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const server = generateKeyPairSync("x25519");
  const now = Date.now();
  const grant = {
    id: randomUUID(), storeId: "store-a", userId: "staff-a", deviceId: randomUUID(),
    userName: "Staff A", authVersion: 0, issuedAt: now - 10_000,
    expiresAt: now + 8 * 60 * 60_000 - 10_000,
    signingKey: JSON.stringify(signing.publicKey.export({ format: "jwk" })),
  };
  const payload = Buffer.from(JSON.stringify(grant)).toString("base64url");
  const token = payload + "." + sign(null, Buffer.from(payload), issuer.privateKey).toString("base64url");
  const prf = randomBytes(32).toString("base64url");
  const fixture = { grant, token, prf, privateKey: signing.privateKey.export({ format: "jwk" }),
    verificationKey: issuer.publicKey.export({ format: "jwk" }), encryptionKey: server.publicKey.export({ format: "jwk" }) };
  await page.evaluate(async (data) => {
    const api = window.OfflineTest;
    const scope = api.createOfflineScope("legacy-store", "legacy-user");
    await api.enqueueOperation(scope, "SALE", { old: "do-not-delete" });
    const prfBytes = Uint8Array.from(atob(data.prf.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    await api.savePersonalProfile({
      ...data.grant, credentialId: "credential-a", prfSalt: data.prf, grant: data.token,
      verificationKey: data.verificationKey, encryptionKey: data.encryptionKey,
    }, "123456", prfBytes, {
      privateKey: data.privateKey,
      catalog: { products: [], customers: [{ id: "private-customer", name: "A PRIVATE CUSTOMER" }], cashSession: null },
    });
  }, fixture);
  const unlock = (pin: string) => page.evaluate(async ({ id, prf, pin }) => {
    const bytes = Uint8Array.from(atob(prf.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    try {
      const unlocked = await window.OfflineTest.unlockPersonalProfile(id, pin, bytes);
      return unlocked.vault.catalog.customers[0].name;
    } catch (error) { return error instanceof Error ? error.message : "unknown"; }
  }, { id: grant.id, prf, pin });

  const persisted = await page.evaluate(async () =>
    JSON.stringify(await window.OfflineTest.getOfflineDb().personalProfiles.toArray()));
  expect(persisted).not.toContain("A PRIVATE CUSTOMER");
  expect(persisted).not.toContain("123456");
  expect(await unlock("123456")).toBe("A PRIVATE CUSTOMER");
  await page.evaluate(async (id) => {
    await window.OfflineTest.getOfflineDb().personalProfiles.update(id, {
      encryptionKey: { kty: "OKP", crv: "X25519", x: "tampered" },
    });
  }, grant.id);
  expect(await unlock("123456")).toBe("OFFLINE_INVALID_PIN");
  await page.evaluate(async ({ id, key }) => {
    await window.OfflineTest.getOfflineDb().personalProfiles.update(id, { encryptionKey: key });
  }, { id: grant.id, key: fixture.encryptionKey });
  await page.clock.fastForward(1100);
  expect(await unlock("123456")).toBe("A PRIVATE CUSTOMER");
  for (let attempt = 0; attempt < 5; attempt++) {
    expect(await unlock("999999")).toBe("OFFLINE_INVALID_PIN");
    await page.clock.fastForward(1100);
  }
  expect(await unlock("123456")).toBe("OFFLINE_PIN_LOCKED");
  await page.clock.fastForward(15 * 60_000);
  expect(await unlock("123456")).toBe("A PRIVATE CUSTOMER");
  for (let attempt = 0; attempt < 10; attempt++) {
    expect(await unlock("999999")).toBe("OFFLINE_INVALID_PIN");
    await page.clock.fastForward(attempt >= 4 ? 15 * 60_000 + 1 : 1100);
  }
  expect(await unlock("123456")).toBe("OFFLINE_PIN_LOCKED");
  await page.clock.fastForward(8 * 60 * 60_000);
  expect(await page.evaluate(async (id) => {
    const api = window.OfflineTest;
    const profile = await api.getOfflineDb().personalProfiles.get(id);
    if (!profile) throw new Error("Missing test profile");
    try { await api.verifyGrant(profile); return "unexpected success"; }
    catch (error) { return error instanceof Error ? error.message : "unknown"; }
  }, grant.id)).toBe("OFFLINE_AUTHORIZATION_EXPIRED");
  expect(await page.evaluate(async () =>
    (await window.OfflineTest.getOfflineDb().operations.toArray())[0].payload)
  ).toEqual({ old: "do-not-delete" });
});
