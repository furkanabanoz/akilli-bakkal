import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product pricing previews scope modes and applies only a fresh confirmed rule", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const localCategoryId = randomUUID();
  const otherCategoryId = randomUUID();
  const foreignCategoryId = randomUUID();
  const localSupplierId = randomUUID();
  const otherSupplierId = randomUUID();
  const foreignSupplierId = randomUUID();
  const weightedProductId = randomUUID();
  const otherProductId = randomUUID();
  const unknownCostProductId = randomUUID();
  const fallbackProductId = randomUUID();
  const foreignProductId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const weightedName = "Pricing weighted cost product";
  const otherName = "Pricing intersection product";
  const unknownCostName = "Pricing unknown cost product";
  const fallbackName = "Pricing purchase fallback product";
  const foreignName = "Foreign pricing product";
  const main = () => page.locator('main[data-ui-page="products"]');
  const previewRows = () => main().locator("ul li");
  const previewUrl = (category: string, supplier: string, mode: string, percent: string, rounding: string) => {
    const query = new URLSearchParams({ category, supplier, mode, percent, rounding });
    return `/products/pricing?${query}`;
  };
  const productPrice = async (id: string) => (await db.query('SELECT "salePrice"::text FROM "Product" WHERE id = $1', [id])).rows[0].salePrice as string;

  const insertProduct = async (input: {
    id: string;
    name: string;
    categoryId: string;
    purchasePrice: string;
    salePrice: string;
    vatRate: string;
    averageCost: string | null;
    inventoryValue: string | null;
    store?: string;
  }) => {
    const productStoreId = input.store ?? storeId;
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", "storeId", "categoryId", unit, "updatedAt") VALUES ($1, $2, $3, $4, $5, 0, $6, $7, \'PIECE\', NOW())',
      [input.id, input.name, input.purchasePrice, input.salePrice, input.vatRate, productStoreId, input.categoryId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 10, $4, $5, NOW())',
      [randomUUID(), input.id, productStoreId, input.averageCost, input.inventoryValue],
    );
  };
  const insertSupplierProductLink = async (supplierId: string, productId: string, invoice: string, unitCost: string) => {
    const purchaseId = randomUUID();
    await db.query(
      'INSERT INTO "Purchase" (id, "storeId", "supplierId", "userId", "invoiceNumber", total, "paidAmount", "createdAt", "netAmount", "vatAmount", "discountAmount") VALUES ($1, $2, $3, $4, $5, $6, 0, NOW(), $6, 0, 0)',
      [purchaseId, storeId, supplierId, ownerId, invoice, unitCost],
    );
    await db.query(
      'INSERT INTO "PurchaseItem" (id, "purchaseId", "productId", "productName", unit, quantity, "unitCost", "lineTotal", "vatRate", "vatAmount", "netAmount", "discountAmount", "priceIncludesVat") VALUES ($1, $2, $3, $4, \'PIECE\', 1, $5, $5, 20, 0, $5, 0, FALSE)',
      [randomUUID(), purchaseId, productId, "Pricing purchase", unitCost],
    );
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "accountingActivatedAt", "updatedAt") VALUES ($1, $2, \'ACTIVE\', NOW(), NOW()), ($3, $4, \'ACTIVE\', NOW(), NOW())',
      [storeId, "Product pricing E2E store", foreignStoreId, "Foreign pricing store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Product pricing owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $3, NOW()), ($6, $7, $8, NOW())',
      [localCategoryId, "Pricing local category", storeId, otherCategoryId, "Pricing other category", foreignCategoryId, "Foreign pricing category", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Supplier" (id, "storeId", name, active, "updatedAt") VALUES ($1, $2, $3, TRUE, NOW()), ($4, $2, $5, TRUE, NOW()), ($6, $7, $8, TRUE, NOW())',
      [localSupplierId, storeId, "Pricing local supplier", otherSupplierId, "Pricing other supplier", foreignSupplierId, foreignStoreId, "Foreign pricing supplier"],
    );
    await insertProduct({ id: weightedProductId, name: weightedName, categoryId: localCategoryId, purchasePrice: "10.00", salePrice: "15.00", vatRate: "20.00", averageCost: "8.000000", inventoryValue: "80.00" });
    await insertProduct({ id: otherProductId, name: otherName, categoryId: otherCategoryId, purchasePrice: "4.00", salePrice: "20.00", vatRate: "10.00", averageCost: "4.000000", inventoryValue: "40.00" });
    await insertProduct({ id: unknownCostProductId, name: unknownCostName, categoryId: localCategoryId, purchasePrice: "0.00", salePrice: "15.00", vatRate: "20.00", averageCost: null, inventoryValue: null });
    await insertProduct({ id: fallbackProductId, name: fallbackName, categoryId: localCategoryId, purchasePrice: "10.00", salePrice: "15.00", vatRate: "20.00", averageCost: null, inventoryValue: null });
    await insertProduct({ id: foreignProductId, name: foreignName, categoryId: foreignCategoryId, purchasePrice: "1.00", salePrice: "9.00", vatRate: "20.00", averageCost: "1.000000", inventoryValue: "10.00", store: foreignStoreId });
    await insertSupplierProductLink(localSupplierId, weightedProductId, "PRICING-WEIGHTED", "8.00");
    await insertSupplierProductLink(localSupplierId, unknownCostProductId, "PRICING-UNKNOWN", "0.00");
    await insertSupplierProductLink(localSupplierId, fallbackProductId, "PRICING-FALLBACK", "10.00");
    await insertSupplierProductLink(otherSupplierId, otherProductId, "PRICING-OTHER", "4.00");
    await insertSupplierProductLink(foreignSupplierId, foreignProductId, "PRICING-FOREIGN", "1.00");

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/products/pricing");
    await expect(main().getByRole("heading", { name: /Toplu sat.* fiyat/i })).toBeVisible();
    await expect(main().getByText(/Hedef k.r marj. KDV hari. sat.. ve kay.tl. ortalama stok maliyeti .zerinden hesaplan.r/i)).toBeVisible();
    await expect(main().locator('select[name="category"] option').filter({ hasText: "Pricing local category" })).toHaveCount(1);
    await expect(main().locator('select[name="category"] option').filter({ hasText: "Foreign pricing category" })).toHaveCount(0);
    await expect(main().locator('select[name="supplier"] option').filter({ hasText: "Pricing local supplier" })).toHaveCount(1);
    await expect(main().locator('select[name="supplier"] option').filter({ hasText: "Foreign pricing supplier" })).toHaveCount(0);

    const controls = main().locator("form").first();
    await controls.locator('select[name="category"]').selectOption(localCategoryId);
    await controls.locator('select[name="supplier"]').selectOption(localSupplierId);
    await controls.locator('select[name="mode"]').selectOption("change");
    await controls.locator('input[name="percent"]').fill("10");
    await controls.locator('select[name="rounding"]').selectOption("0.05");
    await controls.getByRole("button", { name: /Önizle/i }).click();
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({ category: localCategoryId, supplier: localSupplierId, mode: "change", percent: "10", rounding: "0.05" });
    await expect(previewRows()).toHaveCount(3);
    await expect(previewRows().filter({ hasText: weightedName })).toContainText("15.00 TL");
    await expect(previewRows().filter({ hasText: weightedName })).toContainText("16.50 TL");
    await expect(previewRows().filter({ hasText: unknownCostName })).toContainText("16.50 TL");
    await expect(previewRows().filter({ hasText: fallbackName })).toContainText("16.50 TL");
    await expect(main().getByText(foreignName, { exact: true })).toHaveCount(0);
    await expect(main().getByText(otherName, { exact: true })).toHaveCount(0);

    await controls.locator('select[name="mode"]').selectOption("margin");
    await controls.locator('input[name="percent"]').fill("25");
    await controls.getByRole("button", { name: /Önizle/i }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("mode")).toBe("margin");
    await expect(previewRows()).toHaveCount(3);
    await expect(previewRows().filter({ hasText: weightedName })).toContainText("12.80 TL");
    await expect(previewRows().filter({ hasText: unknownCostName })).toContainText("Atlanacak");
    await expect(previewRows().filter({ hasText: fallbackName })).toContainText("16.00 TL");
    for (const [step, expected] of [["0.10", "12.80"], ["0.50", "13.00"], ["1.00", "13.00"]]) {
      await controls.locator('select[name="rounding"]').selectOption(step);
      await controls.getByRole("button", { name: /Önizle/i }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("rounding")).toBe(step);
      await expect(previewRows().filter({ hasText: weightedName })).toContainText(`${expected} TL`);
      expect(await productPrice(weightedProductId)).toBe("15.00");
    }
    for (const invalid of [{ reason: "", confirm: true }, { reason: "Missing confirmation", confirm: false }]) {
      await page.goto(previewUrl(localCategoryId, localSupplierId, "margin", "25", "0.05"));
      const invalidApply = main().locator("form").nth(1);
      await expect.poll(() => invalidApply.evaluate(form => Object.keys(form).some(key => key.startsWith("__reactProps$")))).toBe(true);
      await invalidApply.evaluate(form => {
        if (!(form instanceof HTMLFormElement)) throw new Error("Expected apply form");
        form.noValidate = true;
      });
      await invalidApply.locator('input[name="reason"]').fill(invalid.reason);
      await invalidApply.locator('input[name="confirm"]').setChecked(invalid.confirm);
      await invalidApply.getByRole("button", { name: /kaydet/i }).click();
      await expect(page).toHaveURL(/\/products\/pricing\?error=confirm$/);
      expect(await productPrice(weightedProductId)).toBe("15.00");
      expect((await db.query('SELECT COUNT(*)::int AS count FROM "AuditEvent" WHERE "storeId"=$1', [storeId])).rows).toEqual([{ count: 0 }]);
    }
    await page.goto(previewUrl(localCategoryId, localSupplierId, "margin", "25", "0.05"));
    const applyForm = main().locator("form").nth(1);
    await applyForm.locator('input[name="reason"]').fill("Quarterly weighted margin rule");
    await applyForm.locator('input[name="confirm"]').check();
    await applyForm.getByRole("button", { name: /kaydet/i }).click();
    await expect(page).toHaveURL(/\/products\/pricing\?saved=1&batch=[a-f0-9]{64}$/);
    expect(await productPrice(weightedProductId)).toBe("12.80");
    expect(await productPrice(unknownCostProductId)).toBe("15.00");
    expect(await productPrice(fallbackProductId)).toBe("16.00");
    expect((await db.query(
      'SELECT action, "actorUserId" AS "actorUserId", details FROM "AuditEvent" WHERE "storeId" = $1 AND action = $2',
      [storeId, `PRODUCT_PRICE:${weightedProductId}`],
    )).rows).toEqual([{
      action: `PRODUCT_PRICE:${weightedProductId}`,
      actorUserId: ownerId,
      details: JSON.stringify({ previousPurchase: "10.00", nextPurchase: "10.00", previousSale: "15.00", nextSale: "12.80", averageCost: "8", reason: "Quarterly weighted margin rule", batchId: new URL(page.url()).searchParams.get("batch") }),
    }]);
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "AuditEvent" WHERE "storeId" = $1 AND action = $2', [storeId, `PRODUCT_PRICE:${unknownCostProductId}`])).rows)
      .toEqual([{ count: 0 }]);
    expect((await db.query(
      'SELECT details FROM "AuditEvent" WHERE "storeId" = $1 AND action = $2',
      [storeId, `PRODUCT_PRICE:${fallbackProductId}`],
    )).rows).toEqual([{
      details: JSON.stringify({ previousPurchase: "10.00", nextPurchase: "10.00", previousSale: "15.00", nextSale: "16.00", averageCost: null, reason: "Quarterly weighted margin rule", batchId: new URL(page.url()).searchParams.get("batch") }),
    }]);

    await main().getByRole("link", { name: "Değişen ürünlerin etiketlerini oluştur" }).click();
    await expect(page).toHaveURL(/\/products\/labels\?batch=[a-f0-9]{64}$/);
    await expect(main().getByText(weightedName, { exact: true })).toBeVisible();
    await expect(main().getByText(fallbackName, { exact: true })).toBeVisible();
    await expect(main().getByText(unknownCostName, { exact: true })).toHaveCount(0);
    await expect(main().getByText(foreignName, { exact: true })).toHaveCount(0);

    await page.goto(previewUrl(localCategoryId, localSupplierId, "change", "10", "0.01"));
    await expect(previewRows().filter({ hasText: weightedName })).toContainText("14.08 TL");
    await db.query('UPDATE "Product" SET "salePrice" = 13.00, "updatedAt" = NOW() WHERE id = $1 AND "storeId" = $2', [weightedProductId, storeId]);
    const staleForm = main().locator("form").nth(1);
    await staleForm.locator('input[name="reason"]').fill("Stale pricing rule");
    await staleForm.locator('input[name="confirm"]').check();
    await staleForm.getByRole("button", { name: /kaydet/i }).click();
    await expect(page).toHaveURL(/\/products\/pricing\?error=stale$/);
    expect(await productPrice(weightedProductId)).toBe("13.00");
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "AuditEvent" WHERE "storeId" = $1 AND action = $2', [storeId, `PRODUCT_PRICE:${weightedProductId}`])).rows)
      .toEqual([{ count: 1 }]);

    await page.goto(previewUrl(foreignCategoryId, foreignSupplierId, "change", "10", "0.01"));
    await expect(previewRows()).toHaveCount(0);
    await expect(main().getByText(foreignName, { exact: true })).toHaveCount(0);
    await page.goto(previewUrl(localCategoryId, "", "margin", "100", "0.01"));
    await expect(main().getByRole("alert")).toContainText("Filtre ve oran değerlerini kontrol edin.");
    await expect(previewRows()).toHaveCount(0);
    const limitCategoryId = randomUUID();
    await db.query('INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW())', [limitCategoryId, "Over preview limit", storeId]);
    await db.query('INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "storeId", "categoryId", "updatedAt") SELECT $1 || n::text, \'Limit product \' || n::text, 1, 2, $2, $3, NOW() FROM generate_series(1,101) n', [randomUUID(), storeId, limitCategoryId]);
    await page.goto(previewUrl(limitCategoryId, "", "change", "10", "0.01"));
    await expect(previewRows()).toHaveCount(100);
    await expect(main().getByText("Fiyat önizlemesi · 101 ürün")).toBeVisible();
    await main().getByRole("link", { name: "Sonraki" }).click();
    await expect(previewRows()).toHaveCount(1);
    // Explicit all-products fixed adjustment across categories; approval still required.
    await page.goto("/products/pricing?all=1&mode=amount&percent=2&rounding=0.01");
    await expect(main().getByText("Fiyat önizlemesi · 105 ürün")).toBeVisible();
    await expect(main().getByRole("button", { name: /kaydet/i })).toBeVisible();
    expect(await productPrice(otherProductId)).toBe("20.00");
    await main().getByRole("link", { name: /Ürünlere dön/ }).click();
    await expect(page).toHaveURL(/\/products$/);
  } finally {
    await db.end().catch(() => undefined);
  }
});
