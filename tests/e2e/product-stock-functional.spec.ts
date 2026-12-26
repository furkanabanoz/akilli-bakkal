import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product stock controls record exact legacy inventory movements", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const productId = randomUUID();
  const foreignProductId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const stockPath = () => `/products/${productId}/stock`;
  const main = () => page.locator('main[data-ui-page="products"]');
  const expectError = async (error: string, form: "in" | "out" | "count") => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("error"), url.searchParams.get("form")];
    }).toEqual([stockPath(), error, form]);
    await expect(main().locator('[role="alert"]')).toHaveCount(1);
  };
  const expectSuccess = async (kind: "in" | "out" | "count", before: string, after: string) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("success"), url.searchParams.get("before"), url.searchParams.get("after")];
    }).toEqual([stockPath(), kind, before, after]);
    await expect(main().locator('[role="status"]')).toHaveCount(1);
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())',
      [storeId, "Stock E2E store", foreignStoreId, "Foreign stock store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Stock E2E owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", active, "storeId", unit, "updatedAt") VALUES ($1, $2, 4.00, 9.50, 20.00, 5.000, TRUE, $3, \'KG\', NOW()), ($4, $5, 4.00, 9.50, 20.00, 5.000, TRUE, $6, \'KG\', NOW())',
      [productId, "Stock product", storeId, foreignProductId, "Foreign stock product", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 10.000, NULL, NULL, NOW()), ($4, $5, $6, 10.000, NULL, NULL, NOW())',
      [randomUUID(), productId, storeId, randomUUID(), foreignProductId, foreignStoreId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto(stockPath());
    await expect(main().getByText(/Stok .*yeterli/)).toBeVisible();
    await expect(main().getByText(/0 hareket/)).toBeVisible();
    for (const anchor of ["stock-in", "stock-out", "stock-count", "stock-history"]) {
      await main().locator(`header a[href="#${anchor}"]`).click();
      await expect(page).toHaveURL(new RegExp(`#${anchor}$`));
    }
    await page.goto(stockPath());

    const addForm = main().locator("form#stock-in");
    await addForm.locator('input[name="quantity"]').fill("1.2345");
    await addForm.getByRole("button").click();
    await expectError("INVALID_QUANTITY", "in");

    await page.goto(stockPath());
    await main().locator("form#stock-in input[name=quantity]").fill("2,5");
    await main().locator("form#stock-in input[name=note]").fill("Legacy receipt");
    await main().locator("form#stock-in").getByRole("button").click();
    await expectSuccess("in", "10", "12.5");
    expect((await db.query(
      'SELECT quantity::text, "averageCost"::text, "inventoryValue"::text FROM "Inventory" WHERE "productId" = $1 AND "storeId" = $2',
      [productId, storeId],
    )).rows).toEqual([{ quantity: "12.500", averageCost: null, inventoryValue: null }]);
    expect((await db.query(
      'SELECT type, reason, "quantityChange"::text, "stockBefore"::text, "stockAfter"::text, note, "userId" FROM "StockMovement" WHERE id = (SELECT id FROM "StockMovement" WHERE "productId" = $1 AND note = $2 ORDER BY "createdAt" DESC LIMIT 1)',
      [productId, "Legacy receipt"],
    )).rows).toEqual([{ type: "MANUAL_IN", reason: null, quantityChange: "2.500", stockBefore: "10.000", stockAfter: "12.500", note: "Legacy receipt", userId: ownerId }]);

    await page.goto(stockPath());
    const outForm = main().locator("form#stock-out");
    await outForm.locator('input[name="quantity"]').fill("1");
    await outForm.locator('select[name="reason"]').selectOption("OTHER");
    await outForm.getByRole("button").click();
    await expectError("NOTE_REQUIRED", "out");

    await page.goto(stockPath());
    await main().locator("form#stock-out input[name=quantity]").fill("1.25");
    await main().locator("form#stock-out select[name=reason]").selectOption("DAMAGED");
    await main().locator("form#stock-out input[name=note]").fill("Damaged package");
    await main().locator("form#stock-out").getByRole("button").click();
    await expectSuccess("out", "12.5", "11.25");
    expect((await db.query(
      'SELECT type, reason, "quantityChange"::text, "stockBefore"::text, "stockAfter"::text, note, "userId" FROM "StockMovement" WHERE "productId" = $1 AND note = $2',
      [productId, "Damaged package"],
    )).rows).toEqual([{ type: "MANUAL_OUT", reason: "DAMAGED", quantityChange: "-1.250", stockBefore: "12.500", stockAfter: "11.250", note: "Damaged package", userId: ownerId }]);
    const wasteAudit = (await db.query(
      'SELECT action, details FROM "AuditEvent" WHERE "storeId" = $1 AND "actorUserId" = $2 AND action = \'STOCK_WASTE\'',
      [storeId, ownerId],
    )).rows;
    expect(wasteAudit).toHaveLength(1);
    expect(JSON.parse(wasteAudit[0].details)).toMatchObject({ productId, reason: "DAMAGED", quantity: "1.25" });

    await page.goto(stockPath());
    const staleCountForm = main().locator("form#stock-count");
    await staleCountForm.locator('input[name="quantity"]').fill("9.75");
    await expect.poll(() => staleCountForm.locator('input[name="expectedQuantity"]').evaluate(input =>
      Object.keys(input).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await staleCountForm.locator('input[name="expectedQuantity"]').evaluate(input => {
      if (!(input instanceof HTMLInputElement)) throw new Error("Expected quantity field");
      input.value = "12.5";
    });
    await staleCountForm.getByRole("button").click();
    await expectError("STOCK_CHANGED", "count");

    await page.goto(stockPath());
    await main().locator("form#stock-count input[name=quantity]").fill("9,75");
    await main().locator("form#stock-count input[name=note]").fill("Monthly physical count");
    await main().locator("form#stock-count").getByRole("button").click();
    await expectSuccess("count", "11.25", "9.75");
    expect((await db.query(
      'SELECT quantity::text FROM "Inventory" WHERE "productId" = $1 AND "storeId" = $2',
      [productId, storeId],
    )).rows).toEqual([{ quantity: "9.750" }]);
    expect((await db.query(
      'SELECT type, reason, "quantityChange"::text, "stockBefore"::text, "stockAfter"::text, note, "userId" FROM "StockMovement" WHERE "productId" = $1 AND note = $2',
      [productId, "Monthly physical count"],
    )).rows).toEqual([{ type: "ADJUSTMENT", reason: "COUNT_CORRECTION", quantityChange: "-1.500", stockBefore: "11.250", stockAfter: "9.750", note: "Monthly physical count", userId: ownerId }]);
    expect((await db.query('SELECT count(*)::int AS count FROM "JournalEntry" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ count: 0 }]);
    await expect(main().locator("#stock-history tbody tr")).toHaveCount(3);
    for (const note of ["Legacy receipt", "Damaged package", "Monthly physical count"]) {
      await expect(main().locator("#stock-history tbody tr").filter({ hasText: note })).toBeVisible();
    }

    await page.goto(stockPath());
    await main().locator('header a[href="/products/' + productId + '"]').click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}$`));

    const foreignResponse = await page.goto(`/products/${foreignProductId}/stock`);
    expect([200, 404]).toContain(foreignResponse?.status());
    await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible();
    await expect(main().locator("form")).toHaveCount(0);
    expect((await db.query('SELECT quantity::text FROM "Inventory" WHERE "productId"=$1', [foreignProductId])).rows)
      .toEqual([{ quantity: "10.000" }]);
  } finally {
    await db.end().catch(() => undefined);
  }
});

test("product stock valued ACTIVE flow preserves net cost and journals", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const ownerId = randomUUID();
  const productId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const stockPath = () => `/products/${productId}/stock`;
  const main = () => page.locator('main[data-ui-page="products"]');
  const expectError = async (error: string, form: "out" | "count") => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("error"), url.searchParams.get("form")];
    }).toEqual([stockPath(), error, form]);
    await expect(main().locator('[role="alert"]')).toHaveCount(1);
  };
  const expectSuccess = async (kind: "out" | "count", before: string, after: string) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("success"), url.searchParams.get("before"), url.searchParams.get("after")];
    }).toEqual([stockPath(), kind, before, after]);
    await expect(main().locator('[role="status"]')).toHaveCount(1);
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "accountingActivatedAt", "updatedAt") VALUES ($1, $2, \'ACTIVE\', NOW(), NOW())',
      [storeId, "Valued stock E2E store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Valued stock owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", active, "storeId", unit, "updatedAt") VALUES ($1, $2, 5.00, 12.00, 20.00, 4.000, TRUE, $3, \'KG\', NOW())',
      [productId, "Valued stock product", storeId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 10.000, 5.000000, 50.00, NOW())',
      [randomUUID(), productId, storeId],
    );

    const accounts: Array<[string, string, string]> = [
      ["153", "Ticari Mallar", "ASSET"],
      ["197", "Sayım ve Tesellüm Noksanları", "ASSET"],
      ["397", "Sayım ve Tesellüm Fazlaları", "LIABILITY"],
      ["500", "Sermaye", "EQUITY"],
      ["689", "Diğer Olağandışı Gider ve Zararlar", "EXPENSE"],
    ];
    const accountIds = new Map<string, string>();
    for (const [code, name, type] of accounts) {
      const id = randomUUID();
      accountIds.set(code, id);
      await db.query(
        'INSERT INTO "ChartOfAccount" (id, "storeId", code, name, type, "isActive", "isSystem", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, TRUE, TRUE, NOW(), NOW())',
        [id, storeId, code, name, type],
      );
    }
    const openingJournalId = randomUUID();
    await db.query(
      'INSERT INTO "JournalEntry" (id, "storeId", "createdByUserId", "entryNumber", "entryDate", description, "sourceType", "idempotencyKey", status, "postedAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, 1, NOW(), $4, \'OPENING_BALANCE\', $5, \'POSTED\', NOW(), NOW(), NOW())',
      [openingJournalId, storeId, ownerId, "Opening stock valuation", `opening:${productId}`],
    );
    await db.query(
      'INSERT INTO "JournalLine" (id, "journalEntryId", "accountId", debit, credit, "createdAt") VALUES ($1, $2, $3, 50.00, 0, NOW()), ($4, $2, $5, 0, 50.00, NOW())',
      [randomUUID(), openingJournalId, accountIds.get("153"), randomUUID(), accountIds.get("500")],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto(stockPath());

    const valuedIn = main().locator("form#stock-in");
    await expect(valuedIn.getByRole("button")).toBeDisabled();
    await expect(valuedIn.getByText(/Tedarik.*al.*olu/i)).toBeVisible();
    await expect(main().locator("form#stock-count input[name=confirmedUnitCost]")).toBeVisible();

    const insufficientOut = main().locator("form#stock-out");
    await insufficientOut.locator('input[name="quantity"]').fill("99");
    await insufficientOut.locator('select[name="reason"]').selectOption("DAMAGED");
    await insufficientOut.getByRole("button").click();
    await expectError("INSUFFICIENT_STOCK", "out");

    await page.goto(stockPath());
    const outForm = main().locator("form#stock-out");
    await outForm.locator('input[name="quantity"]').fill("2");
    await outForm.locator('select[name="reason"]').selectOption("DAMAGED");
    await outForm.locator('input[name="note"]').fill("Valued damage");
    await outForm.getByRole("button").click();
    await expectSuccess("out", "10", "8");
    const valuedOut = (await db.query(
      'SELECT id, type, reason, "quantityChange"::text, "stockBefore"::text, "stockAfter"::text, "unitCost"::text, "valueBefore"::text, "valueChange"::text, "valueAfter"::text FROM "StockMovement" WHERE "productId" = $1 AND note = $2',
      [productId, "Valued damage"],
    )).rows[0];
    expect(valuedOut).toMatchObject({ type: "MANUAL_OUT", reason: "DAMAGED", quantityChange: "-2.000", stockBefore: "10.000", stockAfter: "8.000", unitCost: "5.000000", valueBefore: "50.00", valueChange: "-10.00", valueAfter: "40.00" });
    expect((await db.query(
      'SELECT quantity::text, "averageCost"::text, "inventoryValue"::text FROM "Inventory" WHERE "productId" = $1',
      [productId],
    )).rows).toEqual([{ quantity: "8.000", averageCost: "5.000000", inventoryValue: "40.00" }]);
    expect((await db.query(
      'SELECT ca.code, jl.debit::text, jl.credit::text FROM "JournalEntry" je JOIN "JournalLine" jl ON jl."journalEntryId" = je.id JOIN "ChartOfAccount" ca ON ca.id = jl."accountId" WHERE je."sourceId" = $1 ORDER BY ca.code',
      [valuedOut.id],
    )).rows).toEqual([{ code: "153", debit: "0.00", credit: "10.00" }, { code: "689", debit: "10.00", credit: "0.00" }]);

    await page.goto(stockPath());
    const noChangeCount = main().locator("form#stock-count");
    await noChangeCount.locator('input[name="quantity"]').fill("8");
    await noChangeCount.locator('input[name="note"]').fill("No change count");
    await noChangeCount.getByRole("button").click();
    await expectSuccess("count", "8", "8");
    expect((await db.query('SELECT count(*)::int AS count FROM "JournalEntry" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ count: 2 }]);

    await page.goto(stockPath());
    const valuedCount = main().locator("form#stock-count");
    await valuedCount.locator('input[name="quantity"]').fill("10");
    await valuedCount.locator('input[name="confirmedUnitCost"]').fill("6");
    await valuedCount.locator('input[name="note"]').fill("Count surplus at six");
    await valuedCount.getByRole("button").click();
    await expectSuccess("count", "8", "10");
    const valuedCountMovement = (await db.query(
      'SELECT id, type, reason, "quantityChange"::text, "stockBefore"::text, "stockAfter"::text, "unitCost"::text, "valueBefore"::text, "valueChange"::text, "valueAfter"::text FROM "StockMovement" WHERE "productId" = $1 AND note = $2',
      [productId, "Count surplus at six"],
    )).rows[0];
    expect(valuedCountMovement).toMatchObject({ type: "ADJUSTMENT", reason: "COUNT_CORRECTION", quantityChange: "2.000", stockBefore: "8.000", stockAfter: "10.000", unitCost: "6.000000", valueBefore: "40.00", valueChange: "12.00", valueAfter: "52.00" });
    expect((await db.query('SELECT quantity::text, "averageCost"::text, "inventoryValue"::text FROM "Inventory" WHERE "productId" = $1', [productId])).rows)
      .toEqual([{ quantity: "10.000", averageCost: "5.200000", inventoryValue: "52.00" }]);
    expect((await db.query(
      'SELECT ca.code, jl.debit::text, jl.credit::text FROM "JournalEntry" je JOIN "JournalLine" jl ON jl."journalEntryId" = je.id JOIN "ChartOfAccount" ca ON ca.id = jl."accountId" WHERE je."sourceId" = $1 ORDER BY ca.code',
      [valuedCountMovement.id],
    )).rows).toEqual([{ code: "153", debit: "12.00", credit: "0.00" }, { code: "397", debit: "0.00", credit: "12.00" }]);
    expect((await db.query('SELECT count(*)::int AS count FROM "JournalEntry" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ count: 3 }]);
    for (const note of ["Valued damage", "Count surplus at six"]) {
      await expect(main().locator("#stock-history tbody tr").filter({ hasText: note })).toBeVisible();
    }
    await main().locator('form#stock-in a[href="/purchases"]').click();
    await expect(page).toHaveURL(/\/purchases$/);
  } finally {
    await db.end().catch(() => undefined);
  }
});
