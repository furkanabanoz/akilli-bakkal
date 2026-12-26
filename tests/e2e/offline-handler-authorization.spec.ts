import {
  createCipheriv,
  createHash,
  createPublicKey,
  createPrivateKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomUUID,
  sign,
  verify,
} from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

type SignedSale = {
  grant: string;
  createdAt: string;
  request: {
    idempotencyKey: string;
    storeId: string;
    userId: string;
    deviceId: string;
    cashSessionId: string;
    payload: {
      items: { productId: string; quantity: number }[];
      paymentMethod: "CASH";
      discountInput: string;
      cashReceivedInput: string;
      financialSnapshot: {
        products: { productId: string; unitPrice: string; vatRate: string }[];
        subtotal: string;
        discountTotal: string;
        total: string;
      };
    };
  };
  signature: string;
};

type SealedSale = {
  id: string;
  ephemeralKey: string;
  iv: string;
  ciphertext: string;
};

function offlineSigningPrivateKey(secret: string) {
  const seed = createHash("sha256").update(`akilli-bakkal-offline:sign:${secret}`).digest();
  return createPrivateKey({
    key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]),
    format: "der",
    type: "pkcs8",
  });
}

function authorizationValue(value: unknown, secret: string) {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  const privateKey = offlineSigningPrivateKey(secret);
  return `${payload}.${sign(null, Buffer.from(payload), privateKey).toString("base64url")}`;
}

function readAuthorizationValue(token: string, secret: string) {
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !verify(null, Buffer.from(payload), createPublicKey(offlineSigningPrivateKey(secret)), Buffer.from(signature, "base64url"))) {
    throw new Error("Invalid signed status");
  }
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
    revoked: string[];
    deviceRevoked: boolean;
  };
}

test("offline handlers authorize the signed seller while another user is online", async ({ page }) => {
  test.setTimeout(120_000);
  const connectionString = process.env.DATABASE_URL;
  const authSecret = process.env.AUTH_SECRET;
  if (!connectionString || !authSecret) throw new Error("DATABASE_URL and AUTH_SECRET are required.");

  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.delete("schema");
  const db = new Client({ connectionString: databaseUrl.toString() });
  const suffix = randomUUID();
  const storeId = `offline-http-store-${suffix}`;
  const foreignStoreId = `offline-http-foreign-${suffix}`;
  const ownerId = `offline-http-owner-${suffix}`;
  const sellerId = `offline-http-seller-${suffix}`;
  const ownerEmail = `${ownerId}@integration.invalid`;
  const sellerEmail = `${sellerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const productId = `offline-http-product-${suffix}`;
  const deviceId = randomUUID();
  const cashSessionId = randomUUID();
  const credentialId = randomUUID();
  const binding = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const signing = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const signingKey = JSON.stringify(signing.publicKey.export({ format: "jwk" }));
  const staffGrantedAt = new Date(Date.now() - 2_000);
  const credentialCreatedAt = new Date(staffGrantedAt.getTime() + 1_000);
  const grantIssuedAt = staffGrantedAt.getTime();
  const expiresAt = grantIssuedAt + 60 * 60_000;
  const grant = authorizationValue({
    id: credentialId,
    deviceId,
    storeId,
    userId: sellerId,
    userName: "Offline seller",
    authVersion: 0,
    issuedAt: grantIssuedAt,
    expiresAt,
    signingKey,
  }, authSecret);

  await db.connect();
  try {
    const passwordHash = await hash(password, 10);
    await db.query('INSERT INTO "Store" (id,name,"accountingStatus","accountingActivatedAt","updatedAt") VALUES ($1,$2,\'ACTIVE\',$5,NOW()),($3,$4,\'LEGACY\',NULL,NOW())', [
      storeId, "Offline HTTP store", foreignStoreId, "Foreign offline HTTP store", credentialCreatedAt,
    ]);
    await db.query(`INSERT INTO "User" (id,name,email,"passwordHash",role,"emailVerified","storeId","updatedAt")
      VALUES ($1,'Online owner',$2,$3,'OWNER',TRUE,$4,NOW()),
             ($5,'Offline seller',$6,$3,'CASHIER',TRUE,$4,NOW())`, [
      ownerId, ownerEmail, passwordHash, storeId, sellerId, sellerEmail,
    ]);
    await db.query(`INSERT INTO "Product" (id,name,"storeId","salePrice","purchasePrice","vatRate","updatedAt")
      VALUES ($1,'Offline HTTP product',$2,12.50,7.00,20,NOW())`, [productId, storeId]);
    await db.query(`INSERT INTO "Inventory" (id,"productId","storeId",quantity,"averageCost","inventoryValue","updatedAt")
      VALUES ($1,$2,$3,10,7.00,70.00,NOW())`, [randomUUID(), productId, storeId]);
    await db.query(`INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount")
      VALUES ($1,$2,$3,100)`, [cashSessionId, storeId, ownerId]);
    await db.query(`INSERT INTO "PosDevice" (id,"storeId",name,"createdAt","enrolledAt","bindingKey")
      VALUES ($1,$2,'Offline HTTP device',$3,$3,$4)`, [
      deviceId, storeId, staffGrantedAt, JSON.stringify(binding.publicKey.export({ format: "jwk" })),
    ]);
    await db.query(`INSERT INTO "PosDeviceStaff" ("storeId","deviceId","userId","grantedAt") VALUES ($1,$2,$3,$4)`, [
      storeId, deviceId, sellerId, staffGrantedAt,
    ]);
    await db.query(`INSERT INTO "OfflineCredential" (id,"deviceId","storeId","userId","credentialId","publicKey","signingKey","authVersion","expiresAt","createdAt")
      VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$9)`, [
      credentialId, deviceId, storeId, sellerId, randomUUID(), Buffer.from([1]), signingKey, new Date(expiresAt), credentialCreatedAt,
    ]);

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(ownerEmail);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
    const context = page.context();
    expect(await (await context.request.get("/api/auth/session")).ok()).toBe(true);
    const deviceStatus = async () => {
      const timestamp = Date.now();
      const nonce = randomUUID();
      const signature = sign("sha256", Buffer.from(JSON.stringify([deviceId, timestamp, nonce])), {
        key: binding.privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
      return context.request.post("/api/offline/device-status", {
        data: { deviceId, timestamp, nonce, signature },
      });
    };

    const seal = (overrides: { requestStoreId?: string } = {}): SealedSale => {
      const id = randomUUID();
      const sale: SignedSale = {
        grant,
        createdAt: new Date().toISOString(),
        signature: "",
        request: {
          idempotencyKey: id,
          storeId: overrides.requestStoreId ?? storeId,
          userId: sellerId,
          deviceId,
          cashSessionId,
          payload: {
            items: [{ productId, quantity: 1 }],
            paymentMethod: "CASH",
            discountInput: "0",
            cashReceivedInput: "15.00",
            financialSnapshot: {
              products: [{ productId, unitPrice: "12.50", vatRate: "20.00" }],
              subtotal: "12.50",
              discountTotal: "0.00",
              total: "12.50",
            },
          },
        },
      };
      const signingPrivateKey = signing.privateKey;
      sale.signature = sign("sha256", Buffer.from(JSON.stringify([sale.grant, sale.createdAt, sale.request])), {
        key: signingPrivateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
      const ephemeral = generateKeyPairSync("x25519");
      const sealSeed = createHash("sha256").update(`akilli-bakkal-offline:seal:${authSecret}`).digest();
      const sealPrivateKey = createPrivateKey({
        key: Buffer.concat([Buffer.from("302e020100300506032b656e04220420", "hex"), sealSeed]),
        format: "der",
        type: "pkcs8",
      });
      const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: createPublicKey(sealPrivateKey) });
      const secret = Buffer.from(hkdfSync("sha256", shared, Buffer.alloc(0), Buffer.from("offline-sale-v1"), 32));
      const iv = Buffer.from(randomUUID().replaceAll("-", "").slice(0, 24), "hex");
      const cipher = createCipheriv("aes-256-gcm", secret, iv);
      cipher.setAAD(Buffer.from(id));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(sale)), cipher.final(), cipher.getAuthTag()]);
      return {
        id,
        ephemeralKey: ephemeral.publicKey.export({ format: "jwk" }).x!,
        iv: iv.toString("base64url"),
        ciphertext: ciphertext.toString("base64url"),
      };
    };

    const validStatus = await deviceStatus();
    expect(validStatus.status()).toBe(200);
    const validStatusBody = await validStatus.json() as { status: string };
    expect(readAuthorizationValue(validStatusBody.status, authSecret)).toMatchObject({ revoked: [], deviceRevoked: false });
    expect((await db.query('SELECT "lastSeenAt" FROM "PosDevice" WHERE id=$1', [deviceId])).rows[0].lastSeenAt).not.toBeNull();

    const validEnvelope = seal();
    const before = await db.query(`SELECT
      (SELECT COUNT(*)::int FROM "Sale" WHERE "storeId"=$1) AS sales,
      (SELECT COUNT(*)::int FROM "OfflineReceipt" WHERE "storeId"=$1) AS receipts,
      (SELECT COUNT(*)::int FROM "CashMovement" WHERE "storeId"=$1) AS cash,
      (SELECT COUNT(*)::int FROM "JournalEntry" WHERE "storeId"=$1) AS journals`, [storeId]);
    const first = await context.request.post("/api/offline/sealed-sales", { data: validEnvelope });
    expect(first.status()).toBe(200);
    const firstBody = await first.json() as { success: boolean; saleId: string };
    expect(firstBody.success).toBe(true);
    expect((await db.query('SELECT "userId" FROM "Sale" WHERE id=$1 AND "storeId"=$2', [firstBody.saleId, storeId])).rows)
      .toEqual([{ userId: sellerId }]);
    expect((await db.query('SELECT "userId","deviceId","credentialId",state FROM "OfflineReceipt" WHERE id=$1', [validEnvelope.id])).rows)
      .toHaveLength(1);
    expect((await db.query('SELECT "userId" FROM "OfflineReceipt" WHERE id=$1', [validEnvelope.id])).rows[0]["userId"]).toBe(sellerId);
    expect((await db.query('SELECT quantity,"averageCost","inventoryValue" FROM "Inventory" WHERE "productId"=$1', [productId])).rows)
      .toEqual([{ quantity: "9.000", averageCost: "7.000000", inventoryValue: "63.00" }]);
    expect(Number((await db.query('SELECT COALESCE(SUM(amount),0) AS total FROM "CashMovement" WHERE "saleId"=$1', [firstBody.saleId])).rows[0].total).toFixed(2))
      .toBe("12.50");
    const journalRows = await db.query(`SELECT a.code,l.debit,l.credit
      FROM "JournalLine" l JOIN "ChartOfAccount" a ON a.id=l."accountId"
      JOIN "JournalEntry" e ON e.id=l."journalEntryId"
      WHERE e."storeId"=$1 AND e."sourceType"='SALE' AND e."sourceId"=$2 ORDER BY a.code`, [storeId, firstBody.saleId]);
    const journalDelta = Object.fromEntries(journalRows.rows.map(row => [
      row.code, (Number(row.debit) - Number(row.credit)).toFixed(2),
    ]));
    expect(journalDelta).toEqual({ "100": "12.50", "153": "-7.00", "391": "-2.08", "600": "-10.42", "621": "7.00" });
    expect(journalRows.rows.reduce((sum, row) => sum + Number(row.debit), 0).toFixed(2)).toBe("19.50");
    expect(journalRows.rows.reduce((sum, row) => sum + Number(row.credit), 0).toFixed(2)).toBe("19.50");

    const replay = await context.request.post("/api/offline/sealed-sales", { data: validEnvelope });
    expect(replay.status()).toBe(200);
    expect((await replay.json()).saleId).toBe(firstBody.saleId);
    const afterReplay = await db.query(`SELECT
      (SELECT COUNT(*)::int FROM "Sale" WHERE "storeId"=$1) AS sales,
      (SELECT COUNT(*)::int FROM "OfflineReceipt" WHERE "storeId"=$1) AS receipts,
      (SELECT COUNT(*)::int FROM "CashMovement" WHERE "storeId"=$1) AS cash,
      (SELECT COUNT(*)::int FROM "JournalEntry" WHERE "storeId"=$1) AS journals`, [storeId]);
    expect(afterReplay.rows[0]).toEqual({
      sales: before.rows[0].sales + 1,
      receipts: before.rows[0].receipts + 1,
      cash: before.rows[0].cash + 1,
      journals: before.rows[0].journals + 1,
    });

    const tenantTamper = seal({ requestStoreId: foreignStoreId });
    const tenantResponse = await context.request.post("/api/offline/sealed-sales", { data: tenantTamper });
    expect(tenantResponse.status()).toBe(400);
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "OfflineReceipt" WHERE id=$1', [tenantTamper.id])).rows[0].count).toBe(0);
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "Sale" WHERE "storeId"=$1', [storeId])).rows[0].count).toBe(1);

    await db.query('UPDATE "PosDeviceStaff" SET "revokedAt"=NOW() WHERE "storeId"=$1 AND "deviceId"=$2 AND "userId"=$3', [storeId, deviceId, sellerId]);
    const revokedStatus = await deviceStatus();
    expect(revokedStatus.status()).toBe(200);
    const revokedStatusBody = await revokedStatus.json() as { status: string };
    expect(readAuthorizationValue(revokedStatusBody.status, authSecret)).toMatchObject({
      revoked: [credentialId], deviceRevoked: false,
    });
    const revokedSale = seal();
    const revokedResponse = await context.request.post("/api/offline/sealed-sales", { data: revokedSale });
    expect(revokedResponse.status()).toBe(409);
    expect((await db.query('SELECT state,"userId","deviceId" FROM "OfflineReceipt" WHERE id=$1', [revokedSale.id])).rows)
      .toEqual([{ state: "REVIEW", userId: sellerId, deviceId }]);
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "Sale" WHERE "storeId"=$1', [storeId])).rows[0].count).toBe(1);

    // The cookie-gated sync route must bind the submitted seller/store to the session.
    const scopedRequest = {
      idempotencyKey: randomUUID(), cashSessionId, storeId, userId: ownerId, deviceId,
      payload: {
        items: [{ productId, quantity: 1 }], paymentMethod: "CASH", discountInput: "0", cashReceivedInput: "15.00",
        financialSnapshot: { products: [{ productId, unitPrice: "12.50", vatRate: "20.00" }],
          subtotal: "12.50", discountTotal: "0.00", total: "12.50" },
      },
    };
    for (const mismatch of [{ storeId: foreignStoreId }, { userId: sellerId }]) {
      const denied = await context.request.post("/api/offline/sales", { data: { ...scopedRequest, ...mismatch } });
      expect(denied.status()).toBe(403);
      expect(await denied.json()).toMatchObject({ success: false, error: "offline_scope_mismatch" });
    }
    const synced = await context.request.post("/api/offline/sales", { data: scopedRequest });
    expect(synced.status()).toBe(200);
    const syncedBody = await synced.json();
    expect(syncedBody.success).toBe(true);
    const syncedAgain = await context.request.post("/api/offline/sales", { data: scopedRequest });
    expect(syncedAgain.status()).toBe(200);
    expect((await syncedAgain.json()).saleId).toBe(syncedBody.saleId);
    expect((await db.query('SELECT "userId",total FROM "Sale" WHERE id=$1', [syncedBody.saleId])).rows)
      .toEqual([{ userId: ownerId, total: "12.50" }]);
    expect((await db.query('SELECT quantity,"inventoryValue" FROM "Inventory" WHERE "productId"=$1', [productId])).rows)
      .toEqual([{ quantity: "8.000", inventoryValue: "56.00" }]);
    expect((await db.query('SELECT COUNT(*)::int AS count,SUM(amount)::text AS amount FROM "CashMovement" WHERE "storeId"=$1', [storeId])).rows)
      .toEqual([{ count: 2, amount: "25.00" }]);
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "JournalEntry" WHERE "storeId"=$1', [storeId])).rows)
      .toEqual([{ count: 2 }]);
  } finally {
    await db.end();
  }
});
