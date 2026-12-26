import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product supplier prices show scoped latest costs and history deltas", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const productId = randomUUID();
  const foreignProductId = randomUUID();
  const primarySupplierId = randomUUID();
  const cheapSupplierId = randomUUID();
  const inactiveSupplierId = randomUUID();
  const foreignSupplierId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const pagePath = () => `/products/${productId}/supplier-prices`;
  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const daysAhead = (days: number) => new Date(now.getTime() + days * 86_400_000);
  const main = () => page.locator("main").last();
  const insertPurchase = async (input: {
    supplierId: string;
    product: string;
    createdAt: Date;
    invoice: string;
    quantity: string;
    netAmount: string;
    unitCost: string;
    unit?: "KG" | "PIECE";
    vatRate?: string;
    purchaseStoreId?: string;
  }) => {
    const purchaseId = randomUUID();
    const itemId = randomUUID();
    await db.query(
      'INSERT INTO "Purchase" (id, "storeId", "supplierId", "userId", "invoiceNumber", total, "paidAmount", "createdAt", "netAmount", "vatAmount", "discountAmount") VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $6, 0, 0)',
      [purchaseId, input.purchaseStoreId ?? storeId, input.supplierId, ownerId, input.invoice, input.netAmount, input.createdAt],
    );
    await db.query(
      'INSERT INTO "PurchaseItem" (id, "purchaseId", "productId", "productName", unit, quantity, "unitCost", "lineTotal", "vatRate", "vatAmount", "netAmount", "discountAmount", "priceIncludesVat") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $8, 0, FALSE)',
      [itemId, purchaseId, input.product, "Supplier price product", input.unit ?? "KG", input.quantity, input.unitCost, input.netAmount, input.vatRate ?? "20"],
    );
    return { purchaseId, itemId };
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW()), ($3, $4, NOW())',
      [storeId, "Supplier price E2E store", foreignStoreId, "Foreign supplier price store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Supplier price owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", "storeId", unit, "updatedAt") VALUES ($1, $2, 8.00, 15.00, 20.00, 2.000, $3, \'KG\', NOW()), ($4, $5, 8.00, 15.00, 20.00, 2.000, $6, \'KG\', NOW())',
      [productId, "Supplier price product", storeId, foreignProductId, "Foreign supplier product", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Supplier" (id, "storeId", name, active, "updatedAt") VALUES ($1, $2, $3, TRUE, NOW()), ($4, $2, $5, TRUE, NOW()), ($6, $2, $7, FALSE, NOW()), ($8, $9, $10, TRUE, NOW())',
      [primarySupplierId, storeId, "Primary supplier", cheapSupplierId, "Cheap supplier", inactiveSupplierId, "Inactive supplier", foreignSupplierId, foreignStoreId, "Foreign supplier"],
    );

    await insertPurchase({ supplierId: primarySupplierId, product: productId, createdAt: daysAgo(100), invoice: "OLD-001", quantity: "2", netAmount: "16.00", unitCost: "8.000000" });
    await insertPurchase({ supplierId: primarySupplierId, product: productId, createdAt: daysAgo(10), invoice: "CURRENT-001", quantity: "2", netAmount: "20.00", unitCost: "10.000000" });
    await insertPurchase({ supplierId: primarySupplierId, product: productId, createdAt: daysAhead(1), invoice: "FUTURE-001", quantity: "2", netAmount: "198.00", unitCost: "99.000000" });
    await insertPurchase({ supplierId: cheapSupplierId, product: productId, createdAt: daysAgo(5), invoice: "CHEAP-001", quantity: "4", netAmount: "38.00", unitCost: "9.500000" });
    await insertPurchase({ supplierId: inactiveSupplierId, product: productId, createdAt: daysAgo(3), invoice: "INACTIVE-001", quantity: "1", netAmount: "1.00", unitCost: "1.000000" });
    await insertPurchase({ supplierId: primarySupplierId, product: productId, createdAt: daysAgo(2), invoice: "BAD-UNIT-001", quantity: "2", netAmount: "2.00", unitCost: "1.000000", unit: "PIECE" });
    await insertPurchase({ supplierId: foreignSupplierId, product: productId, purchaseStoreId: foreignStoreId, createdAt: daysAgo(2), invoice: "FOREIGN-SUPPLIER-001", quantity: "2", netAmount: "2.00", unitCost: "1.000000" });
    await insertPurchase({ supplierId: foreignSupplierId, product: foreignProductId, createdAt: daysAgo(2), invoice: "FOREIGN-001", quantity: "2", netAmount: "2.00", unitCost: "1.000000" });

    const stored = (await db.query(
      'SELECT p."invoiceNumber" AS invoicenumber, p."storeId", p."supplierId", i."productId", i.unit, i.quantity::text, i."unitCost"::text, i."netAmount"::text, i."vatRate"::text FROM "Purchase" p JOIN "PurchaseItem" i ON i."purchaseId" = p.id WHERE p."storeId" = $1 AND i."productId" = $2 ORDER BY p."invoiceNumber"',
      [storeId, productId],
    )).rows;
    expect(stored).toEqual([
      { invoicenumber: "OLD-001", storeId, supplierId: primarySupplierId, productId, unit: "KG", quantity: "2.000", unitCost: "8.000000", netAmount: "16.00", vatRate: "20.00" },
      { invoicenumber: "CURRENT-001", storeId, supplierId: primarySupplierId, productId, unit: "KG", quantity: "2.000", unitCost: "10.000000", netAmount: "20.00", vatRate: "20.00" },
      { invoicenumber: "BAD-UNIT-001", storeId, supplierId: primarySupplierId, productId, unit: "PIECE", quantity: "2.000", unitCost: "1.000000", netAmount: "2.00", vatRate: "20.00" },
      { invoicenumber: "FUTURE-001", storeId, supplierId: primarySupplierId, productId, unit: "KG", quantity: "2.000", unitCost: "99.000000", netAmount: "198.00", vatRate: "20.00" },
      { invoicenumber: "CHEAP-001", storeId, supplierId: cheapSupplierId, productId, unit: "KG", quantity: "4.000", unitCost: "9.500000", netAmount: "38.00", vatRate: "20.00" },
      { invoicenumber: "INACTIVE-001", storeId, supplierId: inactiveSupplierId, productId, unit: "KG", quantity: "1.000", unitCost: "1.000000", netAmount: "1.00", vatRate: "20.00" },
    ].sort((a, b) => a.invoicenumber.localeCompare(b.invoicenumber)));

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto(pagePath());

    await expect(main().getByRole("heading", { name: /Tedarik.*fiyatlar/i })).toBeVisible();
    await expect(main().getByText(/Son 90 g.*n/)).toBeVisible();
    await expect(main().getByText(/En d.*k pozitif kay.*tl.*birim maliyet.*Cheap supplier.*9,500000/)).toBeVisible();
    await expect(main().locator("form")).toHaveCount(0);
    await expect(main().getByRole("searchbox")).toHaveCount(0);

    const rows = main().locator("table tbody tr");
    await expect(rows).toHaveCount(2);
    for (const text of ["Cheap supplier", "CHEAP-001", "9,500000 TL"]) await expect(rows.nth(0)).toContainText(text);
    for (const text of ["Primary supplier", "CURRENT-001", "10,000000 TL", "8,000000", "2,000000", "%25,0000", "0,500000 TL"]) await expect(rows.nth(1)).toContainText(text);
    await expect(main().getByText("FUTURE-001")).toHaveCount(0);
    await expect(main().getByText("INACTIVE-001")).toHaveCount(0);
    await expect(main().getByText("BAD-UNIT-001")).toHaveCount(0);
    await expect(main().getByText("FOREIGN-SUPPLIER-001")).toHaveCount(0);
    await expect(main().getByText("FOREIGN-001")).toHaveCount(0);

    await expect(main().locator(`a[href="/suppliers/${cheapSupplierId}"]`)).toHaveCount(1);
    await expect(main().locator(`a[href="/suppliers/${primarySupplierId}"]`)).toHaveCount(1);
    for (const supplierId of [cheapSupplierId, primarySupplierId]) {
      await main().locator(`a[href="/suppliers/${supplierId}"]`).click();
      await expect(page).toHaveURL(new RegExp(`/suppliers/${supplierId}$`));
      await page.goto(pagePath());
    }
    await main().getByRole("link", { name: /[ÜÃ].*r.*ne d.*n/i }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}$`));
    const emptyProductId = randomUUID();
    await db.query('INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "storeId", "updatedAt") VALUES ($1, $2, 0, 1, $3, NOW())',
      [emptyProductId, "No purchase history product", storeId]);
    await page.goto(`/products/${emptyProductId}/supplier-prices`);
    await expect(main().getByRole("heading", { name: "Karşılaştırılacak alış kaydı yok" })).toBeVisible();
    await main().getByRole("link", { name: "Alış faturalarını aç" }).click();
    await expect(page).toHaveURL(/\/purchases$/);
    for (const id of [foreignProductId, randomUUID()]) {
      const response = await page.goto(`/products/${id}/supplier-prices`);
      expect([200, 404]).toContain(response?.status());
      await expect(page.getByRole("heading", { name: "404", exact: true })).toBeVisible();
      await expect(page.getByText("Foreign supplier product", { exact: true })).toHaveCount(0);
    }
  } finally {
    await db.end().catch(() => undefined);
  }
});
