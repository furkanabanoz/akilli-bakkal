import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product edit updates fields, activation and barcode scope", async ({ page }) => {
  test.setTimeout(60_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const productId = randomUUID();
  const duplicateProductId = randomUUID();
  const foreignProductId = randomUUID();
  const packageId = randomUUID();
  const categoryId = randomUUID();
  const secondCategoryId = randomUUID();
  const foreignCategoryId = randomUUID();
  const ownerEmail = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const originalBarcode = `869${ownerId.replaceAll("-", "").slice(0, 10)}`;
  const updatedBarcode = `868${productId.replaceAll("-", "").slice(0, 10)}`;
  const duplicateBarcode = `867${duplicateProductId.replaceAll("-", "").slice(0, 10)}`;
  const foreignBarcode = `866${foreignProductId.replaceAll("-", "").slice(0, 10)}`;
  const packageBarcode = `865${productId.replaceAll("-", "").slice(0, 10)}`;
  const main = () => page.locator('main[data-ui-page="products"]');
  const form = () => main().locator("form");
  const alert = () => main().locator('[role="alert"]');
  const editPath = () => `/products/${productId}/edit`;
  const expectError = async (error: string) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("error")];
    }).toEqual([editPath(), error]);
    await expect(alert()).toHaveCount(1);
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())',
      [storeId, "Product edit E2E store", foreignStoreId, "Foreign edit store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Product edit owner", ownerEmail, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $3, NOW()), ($6, $7, $8, NOW())',
      [categoryId, "Original category", storeId, secondCategoryId, "Updated category", foreignCategoryId, "Foreign category", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", active, "storeId", "categoryId", unit, "updatedAt") VALUES ($1, $2, 4.00, 8.00, 10.00, 1.000, FALSE, $3, $4, \'PIECE\', NOW()), ($5, $6, 2.00, 5.00, 10.00, 1.000, TRUE, $3, $4, \'PIECE\', NOW()), ($7, $8, 2.00, 5.00, 10.00, 1.000, TRUE, $9, $10, \'PIECE\', NOW())',
      [productId, "Editable product", storeId, categoryId, duplicateProductId, "Duplicate barcode product", foreignProductId, "Foreign product", foreignStoreId, foreignCategoryId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 3.500, 4.00, 14.00, NOW()), ($4, $5, $3, 1.000, 2.00, 2.00, NOW()), ($6, $7, $8, 1.000, 2.00, 2.00, NOW())',
      [randomUUID(), productId, storeId, randomUUID(), duplicateProductId, randomUUID(), foreignProductId, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "ProductBarcode" (id, barcode, "productId", "storeId", "createdAt") VALUES ($1, $2, $3, $4, NOW()), ($5, $6, $7, $4, NOW()), ($8, $9, $10, $11, NOW()), ($12, $13, $3, $4, NOW())',
      [randomUUID(), originalBarcode, productId, storeId, randomUUID(), duplicateBarcode, duplicateProductId, randomUUID(), foreignBarcode, foreignProductId, foreignStoreId, randomUUID(), packageBarcode],
    );
    await db.query(
      'INSERT INTO "ProductPackage" (id, "storeId", "productId", name, "baseQuantity", "baseUnitSnapshot", "barcodeId", "updatedAt") VALUES ($1, $2, $3, $4, 6, \'PIECE\', (SELECT id FROM "ProductBarcode" WHERE "productId" = $3 AND barcode = $5), NOW())',
      [packageId, storeId, productId, "6-pack", packageBarcode],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(ownerEmail);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto(editPath());

    await form().locator('input[name="activateProduct"]').check();
    await form().getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expectError("activation");
    expect((await db.query('SELECT active FROM "Product" WHERE id=$1', [productId])).rows)
      .toEqual([{ active: false }]);
    await page.goto(editPath());
    const editForm = form();
    await expect(editForm.locator('input[name="name"]')).toHaveValue("Editable product");
    await expect(editForm.locator('textarea[name="barcodes"]')).toHaveValue(originalBarcode);
    await expect(editForm.locator('select[name="categoryId"]')).toHaveValue(categoryId);
    await expect(editForm.locator('textarea[name="barcodes"]')).toHaveValue(originalBarcode);
    await expect(main().getByRole("link", { name: /Ambalajlar.*yönet/i })).toHaveAttribute("href", `/products/${productId}/packages`);
    await main().getByRole("link", { name: /Ambalajlar.*yönet/i }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}/packages$`));
    await page.goto(editPath());
    await main().getByRole("link", { name: "Profili görüntüle", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}$`));
    await page.goto(editPath());
    await expect(editForm.locator('input[name="confirmVat"]')).toBeVisible();
    await expect(editForm.locator('input[name="activateProduct"]')).toBeVisible();
    await main().locator('a[href="#identity"]').click();
    await expect(page).toHaveURL(/\/edit#identity$/);
    await main().locator('a[href="#stock"]').click();
    await expect(page).toHaveURL(/\/edit#stock$/);
    await page.goto(editPath());

    const previewInputs = main().locator('input:not([name])');
    await previewInputs.nth(1).fill("25");
    await main().getByRole("button", { name: /5,50.*fiyat.*forma al/i }).click();
    await expect(form().locator('input[name="salePrice"]')).toHaveValue("5.50");
    await previewInputs.nth(0).fill("6");
    await expect(main().getByText("Önizleme için indirim satış fiyatından düşük olmalıdır.", { exact: true })).toBeVisible();
    await previewInputs.nth(0).fill("0.25");
    await main().locator('select:not([name])').selectOption("margin");
    await previewInputs.nth(1).fill("30");
    await expect(main().getByRole("button", { name: /fiyat.*forma al/i })).toBeVisible();
    await main().getByRole("button", { name: /fiyat.*forma al/i }).click();
    await expect(main().getByRole("button", { name: /6,29/ })).toHaveCount(1);
    await expect(form().locator('input[name="salePrice"]')).toHaveValue("6.29");

    const unitLockForm = form();
    await unitLockForm.locator('select[name="unit"]').selectOption("KG");
    await unitLockForm.getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expectError("package");

    await page.goto(editPath());
    const editFormAfterLock = form();
    await editFormAfterLock.locator('input[name="name"]').fill("Edited product");
    await editFormAfterLock.locator('textarea[name="barcodes"]').fill(`${updatedBarcode}\n${updatedBarcode}2`);
    await editFormAfterLock.locator('select[name="categoryId"]').selectOption(secondCategoryId);
    await editFormAfterLock.locator('select[name="unit"]').selectOption("PIECE");
    await editFormAfterLock.locator('input[name="priceChangeReason"]').fill("Functional edit reason");
    await editFormAfterLock.locator('input[name="purchasePrice"]').fill("6.25");
    await editFormAfterLock.locator('input[name="salePrice"]').fill("13.50");
    await editFormAfterLock.locator('input[name="vatRate"]').fill("20");
    await editFormAfterLock.locator('input[name="minStock"]').fill("4.250");
    await editFormAfterLock.locator('input[name="confirmVat"]').check();
    await editFormAfterLock.locator('input[name="activateProduct"]').check();
    await editFormAfterLock.getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expect(page).toHaveURL(/\/products\?updated=1$/);

    expect((await db.query(
      'SELECT name, "purchasePrice"::text, "salePrice"::text, "vatRate"::text, "minStock"::text, active, unit, "categoryId", "storeId", "updatedAt" FROM "Product" WHERE id = $1',
      [productId],
    )).rows).toEqual([{ name: "Edited product", purchasePrice: "6.25", salePrice: "13.50", vatRate: "20.00", minStock: "4.250", active: true, unit: "PIECE", categoryId: secondCategoryId, storeId, updatedAt: expect.any(Date) }]);
    expect((await db.query(
      'SELECT barcode FROM "ProductBarcode" WHERE "productId" = $1 AND "storeId" = $2 ORDER BY barcode',
      [productId, storeId],
    )).rows).toEqual([{ barcode: packageBarcode }, { barcode: updatedBarcode }, { barcode: `${updatedBarcode}2` }]);
    expect((await db.query(
      'SELECT action, details FROM "AuditEvent" WHERE "storeId" = $1 AND "actorUserId" = $2 AND action = $3',
      [storeId, ownerId, `PRODUCT_PRICE:${productId}`],
    )).rows).toEqual([{ action: `PRODUCT_PRICE:${productId}`, details: expect.stringContaining("Functional edit reason") }]);
    expect((await db.query(
      'SELECT quantity::text, "averageCost"::text, "inventoryValue"::text FROM "Inventory" WHERE "productId" = $1 AND "storeId" = $2',
      [productId, storeId],
    )).rows).toEqual([{ quantity: "3.500", averageCost: "4.000000", inventoryValue: "14.00" }]);

    await page.goto(editPath());
    await main().locator("details").first().locator("summary").click();
    await expect(main().getByText(/Functional edit reason/)).toBeVisible();
    await main().locator(`header a[href="/products/${productId}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}$`));
    await page.goto(editPath());

    const packageBarcodeForm = form();
    await packageBarcodeForm.locator('textarea[name="barcodes"]').fill(`${updatedBarcode}\n${packageBarcode}`);
    await packageBarcodeForm.getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expectError("package");
    expect((await db.query('SELECT barcode FROM "ProductBarcode" WHERE "productId" = $1 ORDER BY barcode', [productId])).rows)
      .toEqual([{ barcode: updatedBarcode }, { barcode: `${updatedBarcode}2` }, { barcode: packageBarcode }].sort((a, b) => a.barcode.localeCompare(b.barcode)));

    await page.goto(editPath());

    const foreignCategoryForm = form();
    await expect.poll(() => foreignCategoryForm.locator('select[name="categoryId"]').evaluate(select =>
      Object.keys(select).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await foreignCategoryForm.locator('select[name="categoryId"]').evaluate((select, id) => {
      if (!(select instanceof HTMLSelectElement)) throw new Error("category select missing");
      select.add(new Option("Foreign category", id));
      select.value = id;
    }, foreignCategoryId);
    await foreignCategoryForm.getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expectError("category");
    expect((await db.query('SELECT "categoryId" FROM "Product" WHERE id = $1', [productId])).rows)
      .toEqual([{ categoryId: secondCategoryId }]);

    await page.goto(editPath());
    const invalidForm = form();
    await expect.poll(() => invalidForm.locator('input[name="name"]').evaluate(input =>
      Object.keys(input).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await invalidForm.locator('input[name="name"]').evaluate((input) => input.removeAttribute("minlength"));
    await invalidForm.locator('input[name="name"]').fill("A");
    await invalidForm.getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expectError("validation");

    await page.goto(editPath());
    const duplicateForm = form();
    await expect.poll(() => duplicateForm.locator('textarea[name="barcodes"]').evaluate(input =>
      Object.keys(input).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await duplicateForm.locator('textarea[name="barcodes"]').fill(duplicateBarcode);
    await expect(duplicateForm.locator('textarea[name="barcodes"]')).toHaveValue(duplicateBarcode);
    await duplicateForm.getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expectError("barcode");
    expect((await db.query('SELECT barcode FROM "ProductBarcode" WHERE "productId" = $1 ORDER BY barcode', [productId])).rows)
      .toEqual([{ barcode: packageBarcode }, { barcode: updatedBarcode }, { barcode: `${updatedBarcode}2` }]);

    await page.goto(editPath());
    await main().getByRole("link", { name: /Vazge/i }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}$`));

    await page.goto(`/products/${duplicateProductId}/edit`);
    await form().locator('select[name="unit"]').selectOption("KG");
    await form().locator('input[name="minStock"]').fill("2.500");
    await form().getByRole("button", { name: /de.*iklikleri kaydet/i }).click();
    await expect(page).toHaveURL(/\/products\?updated=1$/);
    expect((await db.query('SELECT p.unit, p."minStock"::text, i.quantity::text, i."inventoryValue"::text FROM "Product" p JOIN "Inventory" i ON i."productId"=p.id WHERE p.id=$1', [duplicateProductId])).rows)
      .toEqual([{ unit: "KG", minStock: "2.500", quantity: "1.000", inventoryValue: "2.00" }]);

    const foreignResponse = await page.goto(`/products/${foreignProductId}/edit`);
    // Next.js keeps HTTP 200 after streaming starts, including notFound().
    expect([200, 404]).toContain(foreignResponse?.status());
    await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content="noindex"]').first()).toHaveAttribute("content", "noindex");
    await expect(form()).toHaveCount(0);
    await expect(page.getByText("Foreign product", { exact: true })).toHaveCount(0);
    const staleResponse = await page.goto(`/products/${randomUUID()}/edit`);
    expect([200, 404]).toContain(staleResponse?.status());
    await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible();
    await expect(form()).toHaveCount(0);
    expect((await db.query('SELECT name, "salePrice"::text FROM "Product" WHERE id=$1', [foreignProductId])).rows)
      .toEqual([{ name: "Foreign product", salePrice: "5.00" }]);
  } finally {
    await db.end().catch(() => undefined);
  }
});
