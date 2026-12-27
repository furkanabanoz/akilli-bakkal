import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { submitMutatedForm } from "./helpers/submit-mutated-form";

test("LEGACY stock-count list, draft controls, recount, cancel and CSV", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const productId = randomUUID();
  const foreignProductId = randomUUID();
  const categoryId = randomUUID();
  const foreignCategoryId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const listPath = "/products/counts";
  const main = () => page.locator("main").last();
  const countPath = (id: string) => `/products/counts/${id}`;
  const expectError = async (id: string, error: string) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("error")];
    }).toEqual([countPath(id), error]);
    await expect(main().locator('[role="alert"]')).toHaveCount(1);
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())',
      [storeId, "Legacy count E2E store", foreignStoreId, "Foreign count store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Legacy count owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $6, NOW())',
      [categoryId, "Count category", storeId, foreignCategoryId, "Foreign count category", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", "categoryId", unit, "purchasePrice", "salePrice", "vatRate", "minStock", active, "updatedAt") VALUES ($1, $2, $3, $4, \'KG\', 5.00, 10.00, 20.00, 2.000, TRUE, NOW()), ($5, $6, $7, $8, \'KG\', 5.00, 10.00, 20.00, 2.000, TRUE, NOW())',
      [productId, "Apple count product", storeId, categoryId, foreignProductId, "Foreign count product", foreignStoreId, foreignCategoryId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 10.000, NULL, NULL, NOW()), ($4, $5, $6, 4.000, NULL, NULL, NOW())',
      [randomUUID(), productId, storeId, randomUUID(), foreignProductId, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "ProductBarcode" (id, "productId", "storeId", barcode, "createdAt") VALUES ($1, $2, $3, \'APPLE-001\', NOW()), ($4, $5, $6, \'FOREIGN-001\', NOW())',
      [randomUUID(), productId, storeId, randomUUID(), foreignProductId, foreignStoreId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto(listPath);
    await expect(main().getByText(/Hen.*say.*yok/i)).toBeVisible();
    const createForm = main().locator("form").first();
    const title = createForm.locator('input[name="title"]');
    await expect(title).toBeVisible();
    await title.fill("");
    await createForm.getByRole("button", { name: /Taslak olu.*tur/i }).click();
    await expect.poll(() => title.evaluate(el => (el as HTMLInputElement).validity.valid)).toBe(false);

    await page.goto(listPath);
    await createForm.locator('input[name="title"]').fill(" ");
    await createForm.locator('select[name="categoryId"]').selectOption(categoryId);
    await createForm.getByRole("button", { name: /Taslak olu.*tur/i }).click();
    await expect(page).toHaveURL(/\/products\/counts\?error=COUNT_TITLE_REQUIRED$/);
    await expect(main().locator('[role="alert"]')).toHaveCount(1);

    await page.goto(listPath);
    // Submit the forged category in the same hydrated browser task. Editing
    // React-controlled select options before hydration caused the legitimate
    // empty category value to be posted instead of the foreign category.
    await submitMutatedForm(createForm, {
      title: "Foreign category count",
      categoryId: foreignCategoryId,
    });
    await expect(page).toHaveURL(/\/products\/counts\?error=COUNT_INVALID_CATEGORY$/);
    await expect(main().locator('[role="alert"]')).toHaveCount(1);
    expect((await db.query('SELECT count(*)::int AS count FROM "StockCount" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto(listPath);
    await createForm.locator('input[name="title"]').fill("Legacy shelf count");
    await createForm.locator('select[name="categoryId"]').selectOption(categoryId);
    await createForm.getByRole("button", { name: /Taslak olu.*tur/i }).click();
    await expect.poll(() => new URL(page.url()).pathname).toMatch(/\/products\/counts\/[^/]+$/);
    const countId = new URL(page.url()).pathname.split("/").at(-1)!;
    await expect(main().getByText("Apple count product")).toBeVisible();
    await expect(main().getByText(/0 \/ 1/)).toBeVisible();
    await expect((await db.query('SELECT count(*)::int AS count FROM "StockCountLine" WHERE "stockCountId" = $1', [countId])).rows)
      .toEqual([{ count: 1 }]);

    await main().locator('a[href="/products/counts"]').click();
    await expect(page).toHaveURL(/\/products\/counts$/);
    await main().locator(`a[href="${countPath(countId)}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${countPath(countId)}$`));
    await page.goto(listPath);
    await main().locator('a[href="/products"]').click();
    await expect(page).toHaveURL(/\/products$/);
    await page.goto(listPath);
    await main().locator(`a[href="${countPath(countId)}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${countPath(countId)}$`));

    const search = main().getByRole("textbox", { name: "Ürün adı veya barkod" });
    await search.fill("APPLE-001");
    await main().getByRole("button", { name: /Bul/i }).click();
    await expect(page).toHaveURL(new RegExp(`${countPath(countId)}\\?q=APPLE-001$`));
    await expect(main().getByText("Apple count product")).toBeVisible();
    await search.fill("apple-001");
    await main().getByRole("button", { name: /Bul/i }).click();
    await expect(page).toHaveURL(new RegExp(`${countPath(countId)}\\?q=apple-001$`));
    await expect(main().getByText("Apple count product")).toBeVisible();
    await search.fill("missing-product");
    await main().getByRole("button", { name: /Bul/i }).click();
    await expect(main().getByText(/Aramaya uyan.*yok/i)).toBeVisible();
    await main().getByRole("link", { name: "Tümü", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${countPath(countId)}$`));

    const line = main().locator("tbody tr").filter({ hasText: "Apple count product" });
    await line.locator('input[name="countedQuantity"]').fill("12.5");
    await line.locator('input[name="confirmedUnitCost"]').fill("6.25");
    await line.getByRole("button", { name: "Kaydet" }).click();
    await expect.poll(async () => (await db.query(
      'SELECT "countedQuantity"::text AS "countedQuantity", "confirmedUnitCost"::text AS "confirmedUnitCost", version FROM "StockCountLine" l JOIN "StockCount" c ON c.id = l."stockCountId" WHERE c.id = $1',
      [countId],
    )).rows).toEqual([{ countedQuantity: "12.500", confirmedUnitCost: "6.250000", version: 1 }]);

    await page.goto(countPath(countId));
    const hydratedLineForm = main().locator('form[id^="line-"]');
    await expect(hydratedLineForm).toBeVisible();
    await expect(hydratedLineForm.locator('input[name="version"]')).toHaveValue("1");
    await expect.poll(() => hydratedLineForm.locator('input[name="version"]').evaluate(input =>
      Object.keys(input).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await hydratedLineForm.locator('input[name="version"]').evaluate(input => {
      if (!(input instanceof HTMLInputElement)) throw new Error("Expected version input");
      input.value = "0";
    });
    await hydratedLineForm.locator('button[value="save"]').click();
    await expectError(countId, "COUNT_VERSION_CHANGED");

    await db.query('UPDATE "Inventory" SET quantity = 8.000, "updatedAt" = NOW() WHERE "productId" = $1', [productId]);
    await page.goto(countPath(countId));
    await expect(main().locator('form[id^="line-"]')).toBeVisible();
    await main().getByRole("button", { name: /G.*ncel sto.*yeniden say/i }).click();
    await expect.poll(async () => (await db.query(
      'SELECT "expectedQuantity"::text AS "expectedQuantity", "countedQuantity"::text AS "countedQuantity", "confirmedUnitCost"::text AS "confirmedUnitCost", version FROM "StockCountLine" l JOIN "StockCount" c ON c.id = l."stockCountId" WHERE c.id = $1',
      [countId],
    )).rows).toEqual([{ expectedQuantity: "8.000", countedQuantity: null, confirmedUnitCost: null, version: 2 }]);

    await page.goto(countPath(countId));
    const recountedLine = main().locator("tbody tr").filter({ hasText: "Apple count product" });
    await expect(recountedLine).toBeVisible();
    await recountedLine.locator('input[name="countedQuantity"]').fill("7");
    await recountedLine.locator('input[name="confirmedUnitCost"]').fill("6");
    await recountedLine.getByRole("button", { name: "Kaydet" }).click();
    await expect.poll(async () => (await db.query(
      'SELECT "countedQuantity"::text AS "countedQuantity", "confirmedUnitCost"::text AS "confirmedUnitCost", version FROM "StockCountLine" l JOIN "StockCount" c ON c.id = l."stockCountId" WHERE c.id = $1',
      [countId],
    )).rows).toEqual([{ countedQuantity: "7.000", confirmedUnitCost: "6.000000", version: 3 }]);
    await page.goto(countPath(countId));
    const download = page.waitForEvent("download");
    await main().locator('a[href$="/export"]').click();
    const csvDownload = await download;
    await expect(csvDownload.suggestedFilename()).toBe("stok-sayimi.csv");
    const csvPath = await csvDownload.path();
    expect(csvPath).not.toBeNull();
    const csv = await readFile(csvPath!, "utf8");
    expect(csv).toContain(["Legacy shelf count", "DRAFT", "Apple count product", "KG", "8", "7", "'-1"].map(value => '"' + value + '"').join(";"));

    await page.goto(countPath(countId));
    const approveWithoutConfirmation = main().locator("form").filter({ hasText: /Say.*onayla/i });
    await expect(approveWithoutConfirmation).toBeVisible();
    await approveWithoutConfirmation.evaluate(form => {
      if (!(form instanceof HTMLFormElement)) throw new Error("Expected approve form");
      form.noValidate = true;
    });
    await approveWithoutConfirmation.getByRole("button", { name: /Say.*onayla/i }).click();
    await expectError(countId, "COUNT_CONFIRM_REQUIRED");

    await page.goto(countPath(countId));
    const cancelForm = main().locator('form').filter({ hasText: /Tasla.*iptal et/i });
    await expect(cancelForm).toBeVisible();
    await cancelForm.evaluate(form => {
      if (!(form instanceof HTMLFormElement)) throw new Error("Expected cancel form");
      form.noValidate = true;
    });
    await cancelForm.getByRole("button", { name: /Tasla.*iptal et/i }).click();
    await expectError(countId, "COUNT_CONFIRM_REQUIRED");

    await page.goto(countPath(countId));
    const confirmedCancelForm = main().locator('form').filter({ hasText: /Tasla.*iptal et/i });
    await expect(confirmedCancelForm).toBeVisible();
    await confirmedCancelForm.locator('input[name="confirmed"]').check();
    await confirmedCancelForm.getByRole("button", { name: /Tasla.*iptal et/i }).click();
    await expect.poll(async () => (await db.query('SELECT status, version FROM "StockCount" WHERE id = $1', [countId])).rows)
      .toEqual([{ status: "CANCELLED", version: 4 }]);
    expect((await db.query('SELECT quantity::text FROM "Inventory" WHERE "productId" = $1', [productId])).rows)
      .toEqual([{ quantity: "8.000" }]);
    expect((await db.query('SELECT count(*)::int AS count FROM "StockMovement" WHERE "productId" = $1', [productId])).rows)
      .toEqual([{ count: 0 }]);
  } finally {
    await db.end().catch(() => undefined);
  }
});

test("ACTIVE stock-count approval updates valuation and journal", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const ownerId = randomUUID();
  const productId = randomUUID();
  const categoryId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const main = () => page.locator("main").last();
  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "accountingActivatedAt", "updatedAt") VALUES ($1, $2, \'ACTIVE\', NOW(), NOW())',
      [storeId, "Active count E2E store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Active count owner", email, await hash(password, 10), storeId],
    );
    await db.query('INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW())', [categoryId, "Active count category", storeId]);
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", "categoryId", unit, "purchasePrice", "salePrice", "vatRate", "minStock", active, "updatedAt") VALUES ($1, $2, $3, $4, \'KG\', 5.00, 12.00, 20.00, 4.000, TRUE, NOW())',
      [productId, "Valued count product", storeId, categoryId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 10.000, 5.000000, 50.00, NOW())',
      [randomUUID(), productId, storeId],
    );
    const accounts: Array<[string, string, string]> = [["153", "Ticari Mallar", "ASSET"], ["197", "Sayım Noksanları", "ASSET"], ["397", "Sayım Fazlaları", "LIABILITY"], ["500", "Sermaye", "EQUITY"]];
    const accountIds = new Map<string, string>();
    for (const [code, name, type] of accounts) {
      const id = randomUUID();
      accountIds.set(code, id);
      await db.query('INSERT INTO "ChartOfAccount" (id, "storeId", code, name, type, "isActive", "isSystem", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, TRUE, TRUE, NOW(), NOW())', [id, storeId, code, name, type]);
    }
    const openingId = randomUUID();
    await db.query(
      'INSERT INTO "JournalEntry" (id, "storeId", "createdByUserId", "entryNumber", "entryDate", description, "sourceType", "idempotencyKey", status, "postedAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, 1, NOW(), $4, \'OPENING_BALANCE\', $5, \'POSTED\', NOW(), NOW(), NOW())',
      [openingId, storeId, ownerId, "Opening count valuation", `opening:${productId}`],
    );
    await db.query(
      'INSERT INTO "JournalLine" (id, "journalEntryId", "accountId", debit, credit, "createdAt") VALUES ($1, $2, $3, 50.00, 0, NOW()), ($4, $2, $5, 0, 50.00, NOW())',
      [randomUUID(), openingId, accountIds.get("153"), randomUUID(), accountIds.get("500")],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/products/counts");
    await main().locator('input[name="title"]').fill("Active valued count");
    await main().getByRole("button", { name: /Taslak olu.*tur/i }).click();
    await expect.poll(() => new URL(page.url()).pathname).toMatch(/\/products\/counts\/[^/]+$/);
    const countId = new URL(page.url()).pathname.split("/").at(-1)!;
    const line = main().locator("tbody tr").filter({ hasText: "Valued count product" });
    await line.locator('input[name="countedQuantity"]').fill("12");
    await line.locator('input[name="confirmedUnitCost"]').fill("6");
    await line.getByRole("button", { name: "Kaydet" }).click();
    await expect.poll(async () => (await db.query(
      'SELECT "countedQuantity"::text AS "countedQuantity", "confirmedUnitCost"::text AS "confirmedUnitCost", version FROM "StockCountLine" l JOIN "StockCount" c ON c.id = l."stockCountId" WHERE c.id = $1',
      [countId],
    )).rows).toEqual([{ countedQuantity: "12.000", confirmedUnitCost: "6.000000", version: 1 }]);
    await page.goto(`/products/counts/${countId}`);
    const approveForm = main().locator("form").filter({ has: page.getByRole("button", { name: /Say.*onayla/i }) });
    await expect(approveForm).toBeVisible();
    await approveForm.locator('input[name="confirmed"]').check();
    await approveForm.getByRole("button", { name: /Say.*onayla/i }).click();
    await expect.poll(async () => (await db.query('SELECT status, version FROM "StockCount" WHERE id = $1', [countId])).rows)
      .toEqual([{ status: "APPROVED", version: 2 }]);
    await expect(main().getByText(/Onayland/i)).toBeVisible();
    await expect(main().locator('input[name="countedQuantity"]')).toHaveCount(0);
    await expect(main().locator('input[name="confirmedUnitCost"]')).toHaveCount(0);
    await expect(main().getByRole("button", { name: "Kaydet" })).toHaveCount(0);
    await expect(main().getByRole("button", { name: /G.*ncel sto.*yeniden say/i })).toHaveCount(0);
    await expect(main().getByRole("button", { name: /Say.*onayla/i })).toHaveCount(0);
    await expect(main().getByRole("button", { name: /Tasla.*iptal et/i })).toHaveCount(0);
    await expect(main().locator('a[href$="/export"]')).toHaveCount(1);
    await expect(main().locator('a[href="/products/counts"]')).toHaveCount(1);
    expect((await db.query('SELECT quantity::text, "averageCost"::text, "inventoryValue"::text FROM "Inventory" WHERE "productId" = $1', [productId])).rows)
      .toEqual([{ quantity: "12.000", averageCost: "5.166667", inventoryValue: "62.00" }]);
    const movement = (await db.query(
      'SELECT id, type, reason, "quantityChange"::text, "unitCost"::text, "valueBefore"::text, "valueChange"::text, "valueAfter"::text FROM "StockMovement" WHERE "productId" = $1',
      [productId],
    )).rows;
    expect(movement).toEqual([{ id: expect.any(String), type: "ADJUSTMENT", reason: "COUNT_CORRECTION", quantityChange: "2.000", unitCost: "6.000000", valueBefore: "50.00", valueChange: "12.00", valueAfter: "62.00" }]);
    expect((await db.query(
      'SELECT ca.code, jl.debit::text, jl.credit::text FROM "JournalEntry" je JOIN "JournalLine" jl ON jl."journalEntryId" = je.id JOIN "ChartOfAccount" ca ON ca.id = jl."accountId" WHERE je."sourceId" = $1 ORDER BY ca.code',
      [movement[0].id],
    )).rows).toEqual([{ code: "153", debit: "12.00", credit: "0.00" }, { code: "397", debit: "0.00", credit: "12.00" }]);
    expect((await db.query('SELECT count(*)::int AS count FROM "JournalEntry" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ count: 2 }]);
  } finally {
    await db.end().catch(() => undefined);
  }
});

test("stock-count role and tenant boundaries", async ({ browser }) => {
  test.setTimeout(60_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const managerId = randomUUID();
  const cashierId = randomUUID();
  const foreignOwnerId = randomUUID();
  const localCountId = randomUUID();
  const foreignCountId = randomUUID();
  const credentials = [
    { id: ownerId, name: "Count scope owner", role: "OWNER" as const },
    { id: managerId, name: "Count scope manager", role: "MANAGER" as const },
    { id: cashierId, name: "Count scope cashier", role: "CASHIER" as const },
    { id: foreignOwnerId, name: "Foreign count owner", role: "OWNER" as const },
  ].map(item => ({ ...item, email: `${item.id}@integration.invalid`, password: `${randomUUID()}Aa1!` }));
  const login = async (page: import("@playwright/test").Page, email: string, password: string) => {
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())',
      [storeId, "Count access store", foreignStoreId, "Foreign count access store"],
    );
    for (const user of credentials) {
      await db.query(
        'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, $5, TRUE, TRUE, 0, $6, NOW())',
        [user.id, user.name, user.email, await hash(user.password, 10), user.role, user.id === foreignOwnerId ? foreignStoreId : storeId],
      );
    }
    await db.query(
      'INSERT INTO "StockCount" (id, "storeId", "createdById", title, status, version, "updatedAt") VALUES ($1, $2, $3, $4, \'DRAFT\', 0, NOW()), ($5, $6, $7, $8, \'DRAFT\', 0, NOW())',
      [localCountId, storeId, ownerId, "Local scope count", foreignCountId, foreignStoreId, foreignOwnerId, "Foreign scope count"],
    );

    const manager = await browser.newContext();
    const managerPage = await manager.newPage();
    const managerUser = credentials.find(user => user.id === managerId)!;
    await login(managerPage, managerUser.email, managerUser.password);
    await managerPage.goto("/products/counts");
    await expect(managerPage.locator("main").last().getByText("Local scope count")).toBeVisible();
    await expect(managerPage.locator("main").last().getByText("Foreign scope count")).toHaveCount(0);
    await managerPage.goto(`/products/counts/${foreignCountId}`);
    await expect(managerPage.getByRole("heading", { name: "404", exact: true })).toBeVisible();
    await manager.close();

    const cashier = await browser.newContext();
    const cashierPage = await cashier.newPage();
    const cashierUser = credentials.find(user => user.id === cashierId)!;
    await login(cashierPage, cashierUser.email, cashierUser.password);
    await cashierPage.goto("/products/counts");
    await expect(cashierPage).toHaveURL(/\/$/);
    await cashier.close();
  } finally {
    await db.end().catch(() => undefined);
  }
});
