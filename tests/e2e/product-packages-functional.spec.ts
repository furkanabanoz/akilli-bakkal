import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product package creation, limits, toggles and tenant scope", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const productId = randomUUID();
  const inactiveProductId = randomUUID();
  const foreignProductId = randomUUID();
  const inactivePackageId = randomUUID();
  const foreignPackageId = randomUUID();
  const ownerEmail = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const pagePath = (id: string) => `/products/${id}/packages`;
  const main = () => page.locator("main").last();
  const createForm = () => main().locator('form[aria-labelledby="package-add-title"]');
  const expectError = async (id: string, error: string) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("error")];
    }).toEqual([pagePath(id), error]);
    await expect(main().locator('[role="alert"]')).toHaveCount(1);
  };
  const expectSaved = async (id: string) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("saved")];
    }).toEqual([pagePath(id), "1"]);
    await expect(main().locator('[role="status"]')).toHaveCount(1);
  };
  const packageRow = (name: string) => main().locator('section[aria-labelledby="package-list-title"] > div').filter({ hasText: name });

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW()), ($3, $4, NOW())',
      [storeId, "Package E2E store", foreignStoreId, "Foreign package store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Package E2E owner", ownerEmail, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", active, "storeId", unit, "updatedAt") VALUES ($1, $2, 5.00, 10.00, 20.00, 2.000, TRUE, $3, \'KG\', NOW()), ($4, $5, 5.00, 10.00, 20.00, 2.000, FALSE, $3, \'KG\', NOW()), ($6, $7, 5.00, 10.00, 20.00, 2.000, TRUE, $8, \'KG\', NOW())',
      [productId, "Package product", storeId, inactiveProductId, "Inactive package product", foreignProductId, "Foreign package product", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 4.500, NULL, NULL, NOW()), ($4, $5, $3, 1.000, NULL, NULL, NOW()), ($6, $7, $8, 1.000, NULL, NULL, NOW())',
      [randomUUID(), productId, storeId, randomUUID(), inactiveProductId, randomUUID(), foreignProductId, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "ProductBarcode" (id, "productId", "storeId", barcode, "createdAt") VALUES ($1, $2, $3, $4, NOW()), ($5, $6, $7, $8, NOW())',
      [randomUUID(), inactiveProductId, storeId, "INACTIVE-BASE", randomUUID(), foreignProductId, foreignStoreId, "FOREIGN-BASE"],
    );
    await db.query(
      'INSERT INTO "ProductPackage" (id, "storeId", "productId", name, "baseQuantity", "baseUnitSnapshot", active, "updatedAt") VALUES ($1, $2, $3, $4, 4, \'KG\', FALSE, NOW()), ($5, $6, $7, $8, 3, \'KG\', TRUE, NOW())',
      [inactivePackageId, storeId, inactiveProductId, "Archived inactive pack", foreignPackageId, foreignStoreId, foreignProductId, "Foreign pack"],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(ownerEmail);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto(pagePath(productId));
    await expect(main().getByText(/Hen.*ambalaj tan/i)).toBeVisible();
    await expect(createForm().getByRole("button", { name: /Ambalaj tan.*mla/i })).toBeEnabled();

    await createForm().locator('input[name="name"]').fill("Bad factor");
    await createForm().locator('input[name="factor"]').fill("10000.001");
    await createForm().locator('input[name="barcode"]').fill("BAD001");
    await createForm().getByRole("button", { name: /Ambalaj tan.*mla/i }).click();
    await expectError(productId, "PACKAGE_INVALID_FACTOR");

    await page.goto(pagePath(productId));
    await createForm().locator('input[name="name"]').fill("Bad barcode");
    await createForm().locator('input[name="factor"]').fill("6");
    await createForm().locator('input[name="barcode"]').fill("BAD CODE");
    await createForm().getByRole("button", { name: /Ambalaj tan.*mla/i }).click();
    await expectError(productId, "PACKAGE_INVALID_INPUT");

    await page.goto(pagePath(productId));
    await createForm().locator('input[name="name"]').fill("Six pack");
    await createForm().locator('input[name="factor"]').fill("6.5");
    await createForm().locator('input[name="barcode"]').fill("PACK006");
    await createForm().getByRole("button", { name: /Ambalaj tan.*mla/i }).click();
    await expectSaved(productId);
    const savedPackage = (await db.query(
      'SELECT pp.id, pp.name, pp."baseQuantity"::text AS "baseQuantity", pp."baseUnitSnapshot" AS "baseUnitSnapshot", pp.active, pb.barcode FROM "ProductPackage" pp LEFT JOIN "ProductBarcode" pb ON pb.id = pp."barcodeId" WHERE pp."productId" = $1 AND pp."storeId" = $2 AND pp.name = $3',
      [productId, storeId, "Six pack"],
    )).rows;
    expect(savedPackage).toEqual([{ id: expect.any(String), name: "Six pack", baseQuantity: "6.500", baseUnitSnapshot: "KG", active: true, barcode: "PACK006" }]);
    expect((await db.query('SELECT unit, quantity::text, "averageCost"::text, "inventoryValue"::text FROM "Product" p JOIN "Inventory" i ON i."productId" = p.id WHERE p.id = $1', [productId])).rows)
      .toEqual([{ unit: "KG", quantity: "4.500", averageCost: null, inventoryValue: null }]);
    expect((await db.query('SELECT count(*)::int AS count FROM "StockMovement" WHERE "productId" = $1', [productId])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto(pagePath(productId));
    await createForm().locator('input[name="name"]').fill("Six pack");
    await createForm().locator('input[name="factor"]').fill("6.5");
    await createForm().locator('input[name="barcode"]').fill("PACK006");
    await createForm().getByRole("button", { name: /Ambalaj tan.*mla/i }).click();
    await expectSaved(productId);
    expect((await db.query('SELECT count(*)::int AS count FROM "ProductPackage" WHERE "productId" = $1 AND name = $2', [productId, "Six pack"])).rows)
      .toEqual([{ count: 1 }]);

    await page.goto(pagePath(productId));
    await createForm().locator('input[name="name"]').fill("Six pack");
    await createForm().locator('input[name="factor"]').fill("7");
    await createForm().locator('input[name="barcode"]').fill("PACK007");
    await createForm().getByRole("button", { name: /Ambalaj tan.*mla/i }).click();
    await expectError(productId, "PACKAGE_NAME_CONFLICT");

    await page.goto(pagePath(productId));
    await createForm().locator('input[name="name"]').fill("Other pack");
    await createForm().locator('input[name="factor"]').fill("2");
    await createForm().locator('input[name="barcode"]').fill("PACK006");
    await createForm().getByRole("button", { name: /Ambalaj tan.*mla/i }).click();
    await expectError(productId, "PACKAGE_BARCODE_CONFLICT");

    await page.goto(pagePath(productId));
    const activeRow = packageRow("Six pack");
    await activeRow.getByRole("button", { name: /Ar.*ivle/i }).click();
    await expectSaved(productId);
    expect((await db.query('SELECT active FROM "ProductPackage" WHERE "productId" = $1 AND name = $2', [productId, "Six pack"])).rows)
      .toEqual([{ active: false }]);
    await page.goto(pagePath(productId));
    await packageRow("Six pack").getByRole("button", { name: /Etkinle.*tir/i }).click();
    await expectSaved(productId);
    expect((await db.query('SELECT active FROM "ProductPackage" WHERE "productId" = $1 AND name = $2', [productId, "Six pack"])).rows)
      .toEqual([{ active: true }]);

    for (let index = 1; index <= 19; index++) {
      await db.query(
        'INSERT INTO "ProductBarcode" (id, "productId", "storeId", barcode, "createdAt") VALUES ($1, $2, $3, $4, NOW())',
        [randomUUID(), productId, storeId, `BASE-${index}`],
      );
    }
    await page.goto(pagePath(productId));
    await createForm().locator('input[name="name"]').fill("Limit pack");
    await createForm().locator('input[name="factor"]').fill("3");
    await createForm().locator('input[name="barcode"]').fill("PACK-LIMIT");
    await createForm().getByRole("button", { name: /Ambalaj tan.*mla/i }).click();
    await expectError(productId, "PACKAGE_BARCODE_LIMIT");
    expect((await db.query('SELECT count(*)::int AS count FROM "ProductPackage" WHERE "productId" = $1', [productId])).rows)
      .toEqual([{ count: 1 }]);

    await page.goto(pagePath(productId));
    const forgedForm = packageRow("Six pack");
    await expect.poll(() => forgedForm.locator('input[name="packageId"]').evaluate(input =>
      Object.keys(input).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await forgedForm.locator('input[name="packageId"]').evaluate((input, id) => {
      if (!(input instanceof HTMLInputElement)) throw new Error("package input missing");
      input.value = id;
    }, foreignPackageId);
    await forgedForm.getByRole("button", { name: /Ar.*ivle|Etkinle.*tir/i }).click();
    await expectError(productId, "PACKAGE_PRODUCT_NOT_FOUND");
    expect((await db.query('SELECT active FROM "ProductPackage" WHERE id = $1', [foreignPackageId])).rows)
      .toEqual([{ active: true }]);

    await page.goto(pagePath(inactiveProductId));
    await expect(createForm().getByRole("button", { name: /Ambalaj tan.*mla/i })).toBeDisabled();
    await expect(main().getByText(/Archived inactive pack.*Ar.*iv/)).toBeVisible();
    await main().getByRole("button", { name: /Etkinle.*tir/i }).click();
    await expectSaved(inactiveProductId);
    expect((await db.query('SELECT active FROM "ProductPackage" WHERE id = $1', [inactivePackageId])).rows)
      .toEqual([{ active: true }]);

    await page.goto(pagePath(productId));
    await main().getByRole("link", { name: /r.*ne d.*n/i }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${productId}$`));
  } finally {
    await db.end().catch(() => undefined);
  }
});
