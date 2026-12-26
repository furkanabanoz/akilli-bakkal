import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product creation validates fields, scope, prices, stock and barcode", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const localCategoryId = randomUUID();
  const foreignCategoryId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const productName = `Create product ${ownerId.slice(0, 8)}`;
  const barcode = `869${ownerId.replaceAll("-", "").slice(0, 10)}`;

  const main = () => page.locator('main[data-ui-page="products"]');
  const form = () => main().locator("form");
  const alert = () => main().locator('[role="alert"]');
  const expectError = async (error: string) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return [url.pathname, url.searchParams.get("error")];
    }).toEqual(["/products/new", error]);
    await expect(alert()).toHaveCount(1);
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "accountingActivatedAt", "updatedAt") VALUES ($1, $2, \'LEGACY\', NULL, NOW()), ($3, $4, \'LEGACY\', NULL, NOW())',
      [storeId, "Product create E2E store", foreignStoreId, "Foreign product store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Product create owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $6, NOW())',
      [localCategoryId, "Local product category", storeId, foreignCategoryId, "Foreign product category", foreignStoreId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/products/new");
    await expect(main().getByRole("heading", { name: /Yeni .*r.*n/ })).toBeVisible();
    await expect(main().locator('a[href="#identity"]')).toHaveAttribute("href", "#identity");
    await expect(main().locator('a[href="#pricing"]')).toHaveAttribute("href", "#pricing");
    await expect(main().locator('a[href="#stock"]')).toHaveAttribute("href", "#stock");
    for (const section of ["identity", "pricing", "stock"]) {
      await main().locator(`a[href="#${section}"]`).click();
      await expect.poll(() => new URL(page.url()).hash).toBe(`#${section}`);
    }

    const createForm = form();
    await createForm.locator('input[name="name"]').fill(productName);
    await createForm.locator('textarea[name="barcodes"]').fill("");
    await createForm.getByRole("button", { name: /barkod.*ret/i }).click();
    await expect(createForm.locator('textarea[name="barcodes"]')).not.toHaveValue("");
    await createForm.locator('textarea[name="barcodes"]').fill(barcode);
    await createForm.locator('select[name="categoryId"]').selectOption(localCategoryId);
    await createForm.locator('select[name="unit"]').selectOption("KG");
    await createForm.locator('input[name="purchasePrice"]').fill("7.25");
    await createForm.locator('input[name="salePrice"]').fill("12.50");
    await createForm.locator('input[name="vatRate"]').fill("20");
    await createForm.locator('input[name="quantity"]').fill("12.500");
    await createForm.locator('input[name="minStock"]').fill("2.500");
    await createForm.getByRole("button", { name: /r.n.*kaydet/i }).click();
    await expect(page).toHaveURL(/\/products\/[^/]+\?created=1$/);

    const created = (await db.query(
      'SELECT id, name, "purchasePrice"::text, "salePrice"::text, "vatRate"::text, "minStock"::text, unit, "categoryId", "storeId", "updatedAt" FROM "Product" WHERE "storeId" = $1 AND name = $2',
      [storeId, productName],
    )).rows;
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      name: productName,
      purchasePrice: "7.25",
      salePrice: "12.50",
      vatRate: "20.00",
      minStock: "2.500",
      unit: "KG",
      categoryId: localCategoryId,
      storeId,
    });
    expect(created[0].updatedAt).toBeInstanceOf(Date);
    const createdId = created[0].id as string;
    expect((await db.query(
      'SELECT quantity::text, "averageCost"::text, "inventoryValue"::text, "updatedAt" FROM "Inventory" WHERE "productId" = $1 AND "storeId" = $2',
      [createdId, storeId],
    )).rows).toEqual([{ quantity: "12.500", averageCost: null, inventoryValue: null, updatedAt: expect.any(Date) }]);
    expect((await db.query(
      'SELECT barcode, "productId", "storeId" FROM "ProductBarcode" WHERE "storeId" = $1 AND barcode = $2',
      [storeId, barcode],
    )).rows).toEqual([{ barcode, productId: createdId, storeId }]);

    await page.goto("/products/new");
    const invalidForm = form();
    await invalidForm.locator('input[name="name"]').evaluate((input) => input.removeAttribute("minlength"));
    await invalidForm.locator('input[name="name"]').fill("A");
    await invalidForm.locator('input[name="purchasePrice"]').fill("1");
    await invalidForm.locator('input[name="salePrice"]').fill("2");
    await invalidForm.locator('input[name="vatRate"]').fill("0");
    await invalidForm.locator('input[name="quantity"]').fill("0");
    await invalidForm.locator('input[name="minStock"]').fill("0");
    await invalidForm.getByRole("button", { name: /r.n.*kaydet/i }).click();
    await expectError("validation");
    expect((await db.query('SELECT count(*)::int AS count FROM "Product" WHERE "storeId" = $1 AND name = $2', [storeId, "A"])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto("/products/new");
    const duplicateForm = form();
    await duplicateForm.locator('input[name="name"]').fill(`Duplicate barcode ${ownerId.slice(0, 8)}`);
    await duplicateForm.locator('textarea[name="barcodes"]').fill(barcode);
    await duplicateForm.locator('input[name="purchasePrice"]').fill("1");
    await duplicateForm.locator('input[name="salePrice"]').fill("2");
    await duplicateForm.locator('input[name="vatRate"]').fill("0");
    await duplicateForm.locator('input[name="quantity"]').fill("0");
    await duplicateForm.locator('input[name="minStock"]').fill("0");
    await duplicateForm.getByRole("button", { name: /r.n.*kaydet/i }).click();
    await expectError("barcode");
    expect((await db.query('SELECT count(*)::int AS count FROM "Product" WHERE "storeId" = $1 AND name LIKE $2', [storeId, "Duplicate barcode %"])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto("/products/new");
    const foreignForm = form();
    await foreignForm.locator('input[name="name"]').fill(`Foreign category ${ownerId.slice(0, 8)}`);
    await expect.poll(() => foreignForm.locator('select[name="categoryId"]').evaluate(select =>
      Object.keys(select).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await foreignForm.locator('select[name="categoryId"]').evaluate((select, id) => {
      if (!(select instanceof HTMLSelectElement)) throw new Error("Expected category select");
      const option = new Option("Foreign category", id);
      select.add(option);
      select.value = id;
    }, foreignCategoryId);
    await foreignForm.locator('input[name="purchasePrice"]').fill("1");
    await foreignForm.locator('input[name="salePrice"]').fill("2");
    await foreignForm.locator('input[name="vatRate"]').fill("0");
    await foreignForm.locator('input[name="quantity"]').fill("0");
    await foreignForm.locator('input[name="minStock"]').fill("0");
    await foreignForm.getByRole("button", { name: /r.n.*kaydet/i }).click();
    await expectError("category");
    expect((await db.query('SELECT count(*)::int AS count FROM "Product" WHERE "storeId" = $1 AND name LIKE $2', [storeId, "Foreign category %"])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto("/products/new");
    await form().locator('input[name="name"]').fill(productName);
    await expect(form().locator('input[name="confirmDuplicateName"]')).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    await form().getByRole("link", { name: "Stok ekle", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${createdId}/stock$`));
    await page.goto("/products/new");
    await form().locator('input[name="name"]').fill(productName);
    page.once("dialog", dialog => dialog.accept());
    await form().getByRole("link", { name: "Profil", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${createdId}$`));

    await page.goto("/products/new");
    await form().locator('input[name="name"]').fill(productName);
    await expect(form().locator('input[name="confirmDuplicateName"]')).toBeVisible();
    await form().locator('input[name="salePrice"]').fill("2");
    await form().getByRole("button", { name: /r.n.*kaydet/i }).click();
    await expectError("duplicate");
    await form().locator('input[name="confirmDuplicateName"]').check();
    await form().locator('input[name="salePrice"]').fill("2");
    await form().getByRole("button", { name: /r.n.*kaydet/i }).click();
    await expect(page).toHaveURL(/\/products\/[^/]+\?created=1$/);
    expect((await db.query('SELECT COUNT(*)::int AS count FROM "Product" WHERE "storeId"=$1 AND name=$2', [storeId, productName])).rows)
      .toEqual([{ count: 2 }]);

    await page.goto("/products/new");
    const backLink = main().locator('header a[href="/products"]');
    await expect(backLink).toHaveCount(1);
    await backLink.click();
    await expect(page).toHaveURL(/\/products$/);
    await page.goto("/products/new");
    await main().getByRole("link", { name: /Vazge/i }).click();
    await expect(page).toHaveURL(/\/products$/);
  } finally {
    await db.end().catch(() => undefined);
  }
});
