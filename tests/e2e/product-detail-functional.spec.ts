import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product detail renders source-driven values, controls and tenant scope", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const categoryId = randomUUID();
  const foreignCategoryId = randomUUID();
  const productId = randomUUID();
  const foreignProductId = randomUUID();
  const ownerEmail = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const detailPath = () => `/products/${productId}`;

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())',
      [storeId, "Product detail E2E store", foreignStoreId, "Foreign detail store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Detail owner", ownerEmail, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $6, NOW())',
      [categoryId, "Detail category", storeId, foreignCategoryId, "Foreign detail category", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", active, "storeId", "categoryId", unit, "updatedAt") VALUES ($1, $2, 4.25, 10.50, 20.00, 5.000, TRUE, $3, $4, \'PIECE\', NOW()), ($5, $6, 2.00, 5.00, 10.00, 1.000, TRUE, $7, $8, \'PIECE\', NOW())',
      [productId, "Detail product", storeId, categoryId, foreignProductId, "Foreign detail product", foreignStoreId, foreignCategoryId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 12.500, 4.25, 53.13, NOW()), ($4, $5, $6, 2.000, 2.00, 4.00, NOW())',
      [randomUUID(), productId, storeId, randomUUID(), foreignProductId, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "ProductBarcode" (id, barcode, "productId", "storeId", "createdAt") VALUES ($1, $2, $3, $4, $5), ($6, $7, $3, $4, $8), ($9, $10, $11, $12, $5)',
      [randomUUID(), "DETAIL-PRIMARY", productId, storeId, new Date("2026-12-26T08:00:00Z"), randomUUID(), "DETAIL-SECONDARY", new Date("2026-12-26T08:01:00Z"), randomUUID(), "FOREIGN-DETAIL", foreignProductId, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "StockMovement" (id, "productId", "storeId", "userId", type, reason, "quantityChange", "stockBefore", "stockAfter", note, "createdAt") VALUES ($1, $2, $3, $4, \'INITIAL\', NULL, 10.000, 0.000, 10.000, $5, $6), ($7, $2, $3, $4, \'MANUAL_OUT\', \'DAMAGED\', -1.000, 10.000, 9.000, $8, $9), ($10, $2, $3, $4, \'MANUAL_IN\', NULL, 3.500, 9.000, 12.500, $11, $12)',
      [randomUUID(), productId, storeId, ownerId, "Opening detail stock", new Date("2026-12-26T08:10:00Z"), randomUUID(), "Damaged detail stock", new Date("2026-12-26T08:11:00Z"), randomUUID(), "Restock detail stock", new Date("2026-12-26T08:12:00Z")],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(ownerEmail);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto(detailPath());

    const main = page.locator("main").last();
    await expect(main.getByRole("heading", { name: /Ürün profili/ })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Detail product", exact: true })).toBeVisible();
    await expect(main.getByText(/Aktif ürün/)).toBeVisible();
    await expect(main.getByText("Detail category", { exact: true })).toBeVisible();
    await expect(main.getByText("Adet", { exact: true })).toBeVisible();
    await expect(main.getByText("2 barkod", { exact: true })).toHaveCount(2);

    for (const href of [
      "/products",
      `/products/${productId}/stock`,
      `/products/${productId}/packages`,
      `/products/${productId}/supplier-prices`,
      `/products/${productId}/edit`,
    ]) {
      await main.locator(`a[href="${href}"]`).first().click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await page.goto(detailPath());
    }
    for (const href of ["#stok", "#fiyat", "#barkod", "#hareketler"]) {
      await main.locator(`a[href="${href}"]`).click();
      await expect.poll(() => new URL(page.url()).hash).toBe(href);
    }

    const stock = main.locator("#stok");
    await expect(stock.getByText("12,5 adet", { exact: true })).toBeVisible();
    await expect(stock.getByText("5 adet", { exact: true })).toBeVisible();
    await expect(stock.getByText("Stok yeterli", { exact: true })).toBeVisible();
    await expect(stock).toContainText("53,13");
    await expect(stock).toContainText("131,25");
    await expect(main.getByText("%100", { exact: true })).toBeVisible();

    const pricing = main.locator("#fiyat");
    await expect(pricing).toContainText("4,25");
    await expect(pricing).toContainText("10,50");
    // 10.50 / 1.20 = 8.75 net; 8.75 - 4.25 = 4.50 profit.
    await expect(pricing).toContainText("4,50");
    await expect(pricing).toContainText("51,43");
    await expect(pricing).toContainText("105,88");
    await expect(pricing).toContainText("56,25");
    await expect(pricing).toContainText("%20");

    const barcodes = main.locator("#barkod");
    await expect(barcodes.getByText("DETAIL-PRIMARY", { exact: true })).toBeVisible();
    await expect(barcodes.getByText("Birincil barkod", { exact: true })).toBeVisible();
    await expect(barcodes.getByText("DETAIL-SECONDARY", { exact: true })).toBeVisible();
    await expect(barcodes.getByText("Ek barkod 1", { exact: true })).toBeVisible();

    const movements = main.locator("#hareketler");
    const rows = movements.locator("table tbody tr");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText(/3,5/);
    await expect(rows.nth(0)).toContainText(/9.*12,5/);
    await expect(rows.nth(0)).toContainText("Restock detail stock");
    await expect(rows.nth(1)).toContainText(/-1/);
    await expect(rows.nth(1)).toContainText(/10.*9/);
    await expect(rows.nth(1)).toContainText("Damaged detail stock");
    await expect(rows.nth(2)).toContainText(/10/);
    await expect(rows.nth(2)).toContainText("Opening detail stock");
    await expect(movements.getByRole("link", { name: /Tüm stok geçmişi/ })).toHaveAttribute("href", `/products/${productId}/stock`);

    const foreignResponse = await page.goto(`/products/${foreignProductId}`);
    expect([200, 404]).toContain(foreignResponse?.status());
    await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible();
    await expect(page.getByText("Foreign detail product", { exact: true })).toHaveCount(0);
    const staleResponse = await page.goto(`/products/${randomUUID()}`);
    expect([200, 404]).toContain(staleResponse?.status());
    await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible();
    expect((await db.query('SELECT name, "salePrice"::text FROM "Product" WHERE id=$1', [foreignProductId])).rows)
      .toEqual([{ name: "Foreign detail product", salePrice: "5.00" }]);
    await page.goto(detailPath());
    await main.getByRole("button", { name: /Çıkış yap/i }).click();
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await db.end().catch(() => undefined);
  }
});
