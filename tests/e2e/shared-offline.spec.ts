import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hash } from "bcryptjs";
import { Client } from "pg";
import { chromium, expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    saveTestAuthenticatorPrf: (id: string, value: string) => Promise<void>;
  }
}

// The WebAuthn/PIN onboarding UI was retired; supported restart and scope flows
// run in tests/offline/cold-start.spec.ts and sealed receipt checks in integration.
test.skip("A's signed offline sale survives restart and syncs under A while B is online", async () => {
  test.setTimeout(180_000);
  const suffix = randomUUID();
  const storeId = "shared-store-" + suffix;
  const aId = "shared-a-" + suffix;
  const bId = "shared-b-" + suffix;
  const productId = "shared-product-" + suffix;
  const deviceId = randomUUID();
  const password = "Acceptance1!" + suffix;
  const aEmail = "a-" + suffix + "@integration.invalid";
  const bEmail = "b-" + suffix + "@integration.invalid";
  const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";
  const database = new Client({ connectionString: process.env.DATABASE_URL });
  const profile = await mkdtemp(join(tmpdir(), "shared-pos-test-"));
  const externalPrf = new Map<string, string>();
  await database.connect();
  let browser: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined;
  async function login(page: Page, email: string) {
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
  }
  async function authenticator(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "usb",
        hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
        automaticPresenceSimulation: true, hasPrf: true, hasHmacSecret: true },
    });
    return { cdp, authenticatorId };
  }
  async function prepare(page: Page, pin: string) {
    await page.goto("/offline-setup");
    await page.getByLabel("Offline PIN", { exact: true }).fill(pin);
    await page.getByLabel("PIN tekrarı").fill(pin);
    await page.getByRole("button", { name: "Kişisel offline erişimi hazırla" }).click();
    await expect(page).toHaveURL(/\/pos-offline\.html$/, { timeout: 30_000 });
  }
  async function unlock(page: Page, name: string, pin: string) {
    await page.getByLabel("Personel", { exact: true }).selectOption({
      label: name + " · " + deviceId.slice(0, 8),
    });
    await page.getByLabel("Kişisel offline PIN", { exact: true }).fill(pin);
    await page.getByRole("button", { name: "Kişisel anahtarla kilidi aç" }).click();
    await expect(page.getByRole("button", { name: "Kilitle / personel değiştir" })).toBeVisible();
  }
  try {
    await database.query('INSERT INTO "Store" ("id","name","updatedAt") VALUES ($1,$2,NOW())',
      [storeId, "Shared POS test"]);
    for (const [id, name, email, role] of [[aId, "Personel A", aEmail, "OWNER"], [bId, "Personel B", bEmail, "CASHIER"]]) {
      await database.query('INSERT INTO "User" ("id","name","email","passwordHash","role","emailVerified","storeId","updatedAt") VALUES ($1,$2,$3,$4,$5,TRUE,$6,NOW())',
        [id, name, email, await hash(password, 10), role, storeId]);
    }
    await database.query('INSERT INTO "Product" ("id","name","salePrice","purchasePrice","vatRate","storeId","updatedAt") VALUES ($1,$2,12.50,7,20,$3,NOW())',
      [productId, "Paylaşılan ürün", storeId]);
    await database.query('INSERT INTO "Inventory" ("id","productId","storeId","quantity","updatedAt") VALUES ($1,$2,$3,10,NOW())',
      [randomUUID(), productId, storeId]);
    await database.query('INSERT INTO "CashSession" ("id","storeId","openedByUserId","openingAmount") VALUES ($1,$2,$3,100)',
      [randomUUID(), storeId, aId]);
    await database.query('INSERT INTO "PosDevice" ("id","storeId","name") VALUES ($1,$2,$3)',
      [deviceId, storeId, "Shared test device"]);
    for (const userId of [aId, bId]) {
      await database.query('INSERT INTO "PosDeviceStaff" ("storeId","deviceId","userId") VALUES ($1,$2,$3)',
        [storeId, deviceId, userId]);
    }
    browser = await chromium.launchPersistentContext(profile, { headless: true, baseURL });
    browser.setDefaultTimeout(10_000);
    const page = browser.pages()[0];
    await page.exposeFunction("saveTestAuthenticatorPrf", (id: string, value: string) => {
      externalPrf.set(id, value);
    });
    await page.addInitScript(() => {
      const get = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = async (options) => {
        const credential = await get(options) as PublicKeyCredential | null;
        const outputs = credential?.getClientExtensionResults() as
          { prf?: { results?: { first: ArrayBuffer } } } | undefined;
        if (credential && outputs?.prf?.results?.first) {
          const bytes = new Uint8Array(outputs.prf.results.first);
          await window.saveTestAuthenticatorPrf(credential.id, btoa(String.fromCharCode(...bytes)));
        }
        return credential;
      };
    });
    page.on("console", (message) => {
      if (message.type() === "error") console.log("Shared POS browser:", message.text());
    });
    const auth = await authenticator(page);
    await login(page, aEmail);
    await prepare(page, "123456");
    console.log("Shared POS: A enrolled");
    await page.goto("/login");
    await login(page, bEmail);
    await prepare(page, "654321");
    console.log("Shared POS: B enrolled");
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) =>
          navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }));
      }
    });
    await page.reload();
    await expect(page.getByRole("option", { name: "Personel A · " + deviceId.slice(0, 8), exact: true }))
      .toBeAttached();
    const credentials = await auth.cdp.send("WebAuthn.getCredentials", { authenticatorId: auth.authenticatorId });
    await browser.setOffline(true);
    await unlock(page, "Personel A", "123456");
    console.log("Shared POS: A unlocked offline");
    await page.getByRole("button", { name: "Paylaşılan ürün · 12.5 TL" }).click();
    await page.getByLabel("Alınan nakit").fill("15.00");
    await page.getByRole("button", { name: "Offline satışı kaydet" }).click();
    await expect(page.getByRole("status")).toContainText("şifrelenerek kaydedildi");
    console.log("Shared POS: A sale persisted");
    await browser.close();
    browser = undefined;

    browser = await chromium.launchPersistentContext(profile, { headless: true, baseURL });
    browser.setDefaultTimeout(10_000);
    const restarted = browser.pages()[0];
    restarted.on("console", (message) => {
      if (message.type() === "error") console.log("Restarted POS browser:", message.text());
    });
    const restoredAuth = await authenticator(restarted);
    const bCredentials = credentials.credentials.filter((row) => row.userName === bEmail);
    expect(bCredentials).toHaveLength(1);
    for (const credential of bCredentials) {
      await restoredAuth.cdp.send("WebAuthn.addCredential", {
        authenticatorId: restoredAuth.authenticatorId, credential,
      });
    }
    // CDP exports credential keys but not PRF secrets. Model the persistent state
    // of B's external hardware key outside the restarted browser. Native WebAuthn
    // presence, UV and credential selection still execute before supplying PRF.
    const bPrf = Object.fromEntries(bCredentials.map((credential) => {
      const id = Buffer.from(credential.credentialId, "base64").toString("base64url");
      const prf = externalPrf.get(id);
      if (!prf) throw new Error("Virtual authenticator did not provide B's PRF");
      return [id, prf];
    }));
    await restarted.addInitScript((secrets) => {
      const get = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = async (options) => {
        const credential = await get(options) as PublicKeyCredential | null;
        if (!credential || !secrets[credential.id]) return credential;
        const outputs = credential.getClientExtensionResults();
        const first = Uint8Array.from(atob(secrets[credential.id]), (c) => c.charCodeAt(0)).buffer;
        Object.defineProperty(credential, "getClientExtensionResults", {
          value: () => ({ ...outputs, prf: { results: { first } } }),
        });
        return credential;
      };
    }, bPrf);
    await browser.setOffline(true);
    await restarted.goto("/pos-offline.html");
    console.log("Shared POS: persisted stores", await restarted.evaluate(async () => {
      const request = indexedDB.open("akilli-bakkal-offline");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = db.transaction(["personalProfiles", "sealedOperations"], "readonly");
      const count = (name: string) => new Promise<number>((resolve) => {
        const request = transaction.objectStore(name).count();
        request.onsuccess = () => resolve(request.result);
      });
      const result = await Promise.all([count("personalProfiles"), count("sealedOperations")]);
      db.close();
      return result;
    }));
    await expect(restarted.locator('select[aria-label="Personel"] option')).toHaveCount(3);
    console.log("Shared POS: restored profiles", await restarted.locator('select[aria-label="Personel"] option').allTextContents());
    await unlock(restarted, "Personel B", "654321");
    console.log("Shared POS: B unlocked after browser restart");
    await expect(restarted.getByRole("heading", { name: "Satış sepeti" })).toBeVisible();
    await expect(restarted.getByLabel("Miktar")).toHaveCount(0);
    await expect(restarted.getByLabel("Alınan nakit")).toHaveValue("");
    await expect(restarted.getByText("Personel A", { exact: true })).not.toBeVisible();
    const secondTab = await browser.newPage();
    await secondTab.goto("/pos-offline.html");
    await expect(secondTab.getByRole("button", { name: "Kişisel anahtarla kilidi aç" })).toBeVisible();
    await expect(secondTab.getByLabel("Miktar")).toHaveCount(0);
    let responseLost = false;
    await browser.route("**/api/offline/sealed-sales", async (route) => {
      if (!responseLost) {
        responseLost = true;
        await route.fetch();
        await route.abort("connectionreset");
      } else {
        await route.continue();
      }
    });
    await browser.setOffline(false);
    await expect.poll(async () => {
      const rows = await database.query('SELECT "userId" FROM "Sale" WHERE "storeId"=$1', [storeId]);
      return rows.rows;
    }, { timeout: 30_000 }).toEqual([{ userId: aId }]);
    await expect.poll(async () => {
      const rows = await database.query('SELECT "state" FROM "OfflineReceipt" WHERE "storeId"=$1', [storeId]);
      return rows.rows;
    }).toEqual([{ state: "SYNCED" }]);
    await expect.poll(async () => restarted.evaluate(async () => {
      const request = indexedDB.open("akilli-bakkal-offline");
      const db = await new Promise<IDBDatabase>((resolve) => {
        request.onsuccess = () => resolve(request.result);
      });
      const read = db.transaction("sealedOperations", "readonly").objectStore("sealedOperations").getAll();
      const rows = await new Promise<{ status: string }[]>((resolve) => { read.onsuccess = () => resolve(read.result); });
      db.close();
      return rows.map((row) => row.status);
    }), { timeout: 40_000 }).toEqual(["SYNCED"]);
    expect(responseLost).toBe(true);
    await secondTab.close();
    await restarted.goto("/pos-offline.html");
    await expect.poll(async () =>
      Number((await database.query('SELECT count(*) FROM "Sale" WHERE "storeId"=$1', [storeId])).rows[0].count)
    ).toBe(1);
    await login(restarted, aEmail);
    await restarted.goto("/pos-devices/history");
    await expect(restarted.getByRole("heading", { name: "Personel A · Shared test device" })).toBeVisible();
    await expect(restarted.getByText("Paylaşılan ürün · 1", { exact: true })).toBeVisible();
  } finally {
    await browser?.close();
    await database.end();
    await rm(profile, { recursive: true, force: true });
  }
});
