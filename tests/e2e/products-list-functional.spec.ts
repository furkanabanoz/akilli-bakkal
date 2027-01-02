import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("products list searches, filters, views rows and scopes roles", async ({ browser, page }) => {
  test.setTimeout(100_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const cashierId = randomUUID();
  const produceId = randomUUID();
  const otherCategoryId = randomUUID();
  const alphaId = randomUUID();
  const betaId = randomUUID();
  const gammaId = randomUUID();
  const omegaId = randomUUID();
  const foreignProductId = randomUUID();
  const ownerEmail = `${ownerId}@integration.invalid`;
  const cashierEmail = `${cashierId}@integration.invalid`;
  const ownerPassword = `${randomUUID()}Aa1!`;
  const cashierPassword = `${randomUUID()}Aa1!`;
  const main = (target: typeof page) => target.locator('main[data-ui-page="products"]');
  const listRows = (target: typeof page) => main(target).locator("tbody tr");
  const signIn = async (target: typeof page, email: string, password: string) => {
    await target.goto("/login");
    await target.getByLabel("E-posta adresi").fill(email);
    await target.getByLabel("Parola").fill(password);
    await target.locator('button[type="submit"]').click();
    await expect(target).toHaveURL(/\/$/);
  };
  const expectNames = async (names: string[]) => {
    await expect(listRows(page).locator("td:first-child a")).toHaveText(names);
  };

  await db.connect();
  let cashierContext: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW()), ($3, $4, NOW())',
      [storeId, "Products list E2E store", foreignStoreId, "Foreign products store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW()), ($6, $7, $8, $9, \'CASHIER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Products list owner", ownerEmail, await hash(ownerPassword, 10), storeId, cashierId, "Products list cashier", cashierEmail, await hash(cashierPassword, 10)],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $3, NOW())',
      [produceId, "Produce", storeId, otherCategoryId, "Other category"],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "purchasePrice", "salePrice", "vatRate", "minStock", active, "storeId", "categoryId", unit, "updatedAt") VALUES ($1, \'Alpha product\', 4.00, 10.00, 20.00, 5.000, TRUE, $5, $6, \'KG\', NOW()), ($2, \'Beta product\', 3.00, 8.00, 20.00, 2.000, TRUE, $5, $6, \'PIECE\', NOW()), ($3, \'Gamma product\', 6.00, 15.00, 20.00, 3.000, TRUE, $5, $7, \'KG\', NOW()), ($4, \'Omega product\', 2.00, 5.00, 20.00, 5.000, FALSE, $5, $7, \'KG\', NOW()), ($8, \'Foreign secret product\', 1.00, 2.00, 20.00, 1.000, TRUE, $9, NULL, \'KG\', NOW())',
      [alphaId, betaId, gammaId, omegaId, storeId, produceId, otherCategoryId, foreignProductId, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "averageCost", "inventoryValue", "updatedAt") VALUES ($1, $2, $3, 2.000, NULL, NULL, NOW()), ($4, $5, $3, 0.000, NULL, NULL, NOW()), ($6, $7, $3, 10.000, NULL, NULL, NOW()), ($8, $9, $3, 1.000, NULL, NULL, NOW()), ($10, $11, $12, 4.000, NULL, NULL, NOW())',
      [randomUUID(), alphaId, storeId, randomUUID(), betaId, randomUUID(), gammaId, randomUUID(), omegaId, randomUUID(), foreignProductId, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "ProductBarcode" (id, "productId", "storeId", barcode, "createdAt") VALUES ($1, $2, $3, \'ALPHA-111\', NOW()), ($4, $5, $3, \'GAMMA-222\', NOW()), ($6, $7, $8, \'FOREIGN-999\', NOW())',
      [randomUUID(), alphaId, storeId, randomUUID(), gammaId, randomUUID(), foreignProductId, foreignStoreId],
    );

    const stored = (await db.query(
      'SELECT p.name, p.active, p."storeId", p."categoryId", p."purchasePrice"::text, p."salePrice"::text, p."minStock"::text, i.quantity::text FROM "Product" p JOIN "Inventory" i ON i."productId" = p.id WHERE p."storeId" = $1 ORDER BY p.name',
      [storeId],
    )).rows;
    expect(stored).toEqual([
      { name: "Alpha product", active: true, storeId, categoryId: produceId, purchasePrice: "4.00", salePrice: "10.00", minStock: "5.000", quantity: "2.000" },
      { name: "Beta product", active: true, storeId, categoryId: produceId, purchasePrice: "3.00", salePrice: "8.00", minStock: "2.000", quantity: "0.000" },
      { name: "Gamma product", active: true, storeId, categoryId: otherCategoryId, purchasePrice: "6.00", salePrice: "15.00", minStock: "3.000", quantity: "10.000" },
      { name: "Omega product", active: false, storeId, categoryId: otherCategoryId, purchasePrice: "2.00", salePrice: "5.00", minStock: "5.000", quantity: "1.000" },
    ]);

    await signIn(page, ownerEmail, ownerPassword);
    await page.goto("/products");
    const ownerMain = main(page);
    const stats = ownerMain.getByRole("navigation", { name: "Ürün ve stok durumu filtreleri" }).locator("a");
    await expect(stats).toHaveCount(5);
    await expect(stats.nth(0)).toContainText("4");
    await expect(stats.nth(1)).toContainText("3");
    await expect(stats.nth(2)).toContainText("1");
    await expect(stats.nth(3)).toContainText("2");
    await expect(stats.nth(4)).toContainText("1");
    await expect(ownerMain.getByText("Foreign secret product")).toHaveCount(0);
    await expectNames(["Alpha product", "Beta product", "Gamma product", "Omega product"]);
    for (const text of ["ALPHA-111", "₺10,00", "2", "Minimum: 5"]) await expect(listRows(page).filter({ hasText: "Alpha product" })).toContainText(text);

    const alphaRow = listRows(page).filter({ hasText: "Alpha product" });
    await expect(alphaRow.locator(`a[href="/products/${alphaId}"]`)).toHaveCount(2);
    await expect(alphaRow.locator(`a[href="/products/${alphaId}/stock"]`)).toHaveCount(1);
    await expect(alphaRow.locator(`a[href="/products/${alphaId}/edit"]`)).toHaveCount(1);
    await expect(ownerMain.locator('a[href="/products/new"]')).toHaveCount(2);

    await alphaRow.locator('td:first-child a').click();
    await expect(page).toHaveURL(new RegExp(`/products/${alphaId}$`));
    await page.goto("/products");
    await listRows(page).filter({ hasText: "Alpha product" }).locator(`a[href="/products/${alphaId}/stock"]`).click();
    await expect(page).toHaveURL(new RegExp(`/products/${alphaId}/stock$`));
    await page.goto("/products");
    await listRows(page).filter({ hasText: "Alpha product" }).locator(`a[href="/products/${alphaId}/edit"]`).click();
    await expect(page).toHaveURL(new RegExp(`/products/${alphaId}/edit$`));
    await page.goto("/products");
    await ownerMain.locator('header a[href="/products/new"]').first().click();
    await expect(page).toHaveURL(/\/products\/new$/);
    await page.goto("/products");
    const operationMenu = ownerMain.locator("details").first();
    await operationMenu.locator("summary").click();
    const operationHrefs = await operationMenu.locator("nav a").evaluateAll(links => links.map(link => (link as HTMLAnchorElement).getAttribute("href")));
    expect(operationHrefs).toEqual([
      "/products/counts", "/products/analysis", "/products?audit=1", "/products/import", "/products/pricing", "/products/campaigns", "/products/labels",
    ]);
    for (const href of operationHrefs) {
      if (!href) throw new Error("product operation link missing");
      if (!await operationMenu.locator("nav").isVisible()) await operationMenu.locator("summary").click();
      await operationMenu.locator(`nav a[href="${href}"]`).click();
      await expect.poll(() => { const url = new URL(page.url()); return url.pathname + url.search; }).toBe(href);
      if (href === "/products?audit=1") await expect(page.getByRole("heading", { name: "Stok tutarlılık denetimi" })).toBeVisible();
      await page.goto("/products");
    }

    const filters = ownerMain.getByTestId("products-filters");
    await filters.getByRole("searchbox").fill("Alpha product");
    await filters.getByRole("button", { name: "Ara", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("Alpha product");
    await expectNames(["Alpha product"]);

    await page.goto("/products");
    await filters.getByRole("searchbox").fill("GAMMA-222");
    await filters.getByRole("button", { name: "Ara", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("GAMMA-222");
    await expectNames(["Gamma product"]);

    await page.goto("/products");
    await filters.getByRole("searchbox").fill("no-such-product");
    await filters.getByRole("button", { name: "Ara", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("no-such-product");
    await expect(ownerMain.getByText(/r.*n bulunamad/i)).toBeVisible();
    await ownerMain.locator('a[href="/products"]').last().click();
    await expect(page).toHaveURL(/\/products$/);

    const checkFilter = async (href: string, names: string[]) => {
      await page.goto("/products");
      await ownerMain.locator(`a[href="${href}"]`).first().click();
      await expect(page).toHaveURL(new RegExp(`${href.replace("?", "\\?")}$`));
      await expectNames(names);
    };
    await checkFilter(`/products?category=${produceId}`, ["Alpha product", "Beta product"]);
    for (const [value, names] of [["present", ["Alpha product", "Gamma product"]], ["missing", ["Beta product", "Omega product"]]] as const) {
      await page.goto("/products");
      await filters.getByRole("combobox", { name: "Barkod durumu" }).selectOption(value);
      await filters.getByRole("button", { name: "Ara", exact: true }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("barcode")).toBe(value);
      await expectNames([...names]);
    }
    await checkFilter("/products?stock=available", ["Alpha product", "Gamma product", "Omega product"]);
    await checkFilter("/products?stock=low", ["Alpha product", "Omega product"]);
    await checkFilter("/products?stock=empty", ["Beta product"]);
    await checkFilter("/products?status=active", ["Alpha product", "Beta product", "Gamma product"]);
    await checkFilter("/products?status=passive", ["Omega product"]);
    await ownerMain.getByTestId("products-reset").click();
    await expect(page).toHaveURL(/\/products$/);

    await page.goto("/products?q=Alpha%20product&barcode=present");
    await ownerMain.locator('a[href*="stock=low"]').last().click();
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams.entries())).toEqual({ q: "Alpha product", barcode: "present", stock: "low" });
    await expectNames(["Alpha product"]);
    await ownerMain.locator('a[href*="status=active"]').last().click();
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams.entries())).toEqual({ q: "Alpha product", barcode: "present", stock: "low", status: "active" });
    await ownerMain.locator(`a[href*="category=${produceId}"]`).last().click();
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams.entries())).toEqual({ q: "Alpha product", barcode: "present", stock: "low", status: "active", category: produceId });
    await expectNames(["Alpha product"]);
    await ownerMain.getByTestId("products-reset").click();
    await expect(page).toHaveURL(/\/products$/);

    await ownerMain.getByTestId("products-columns").click();
    const columns: Array<[string, RegExp]> = [
      ["barcode", /Barkod/i],
      ["category", /Kategori/i],
      ["cost", /Al.*fiyat/i],
      ["price", /Sat.*fiyat/i],
      ["stock", /Stok/i],
    ];
    for (const [column, heading] of columns) {
      await ownerMain.getByTestId(`products-column-${column}`).uncheck();
      await expect(ownerMain.getByRole("columnheader", { name: heading })).toHaveCount(0);
      await ownerMain.getByTestId(`products-column-${column}`).check();
      await expect(ownerMain.getByRole("columnheader", { name: heading })).toHaveCount(1);
    }
    await ownerMain.getByTestId("products-column-barcode").uncheck();
    await ownerMain.getByTestId("products-column-category").uncheck();
    await page.reload();
    await expect(ownerMain.getByRole("columnheader", { name: /Barkod/i })).toHaveCount(0);
    await expect(ownerMain.getByRole("columnheader", { name: /Kategori/i })).toHaveCount(0);
    await ownerMain.getByTestId("products-columns").click();
    await ownerMain.getByTestId("products-column-barcode").check();
    await ownerMain.getByTestId("products-column-category").check();

    await alphaRow.locator('[data-testid="products-row-select"]').check();
    await expect(ownerMain.getByTestId("products-csv")).toBeVisible();
    await expect(ownerMain.getByTestId("products-labels")).toHaveAttribute("href", `/products/labels?ids=${alphaId}`);
    await expect(ownerMain.getByTestId("products-pricing")).toHaveAttribute("href", `/products/pricing?ids=${alphaId}`);
    const download = page.waitForEvent("download");
    await ownerMain.getByTestId("products-csv").click();
    const csvDownload = await download;
    await expect(csvDownload.suggestedFilename()).toBe("secili-urunler.csv");
    const csvPath = await csvDownload.path();
    expect(csvPath).not.toBeNull();
    const csv = await readFile(csvPath!, "utf8");
    expect(csv).toContain('"Alpha product";"Aktif";"ALPHA-111";"Produce";"4";"10";"2"');
    expect(csv).not.toContain("Beta product");
    await ownerMain.getByTestId("products-labels").click();
    await expect(page).toHaveURL(new RegExp(`/products/labels\\?ids=${alphaId}$`));
    await expect(page.locator(".retail-label")).toHaveCount(1);
    await page.getByLabel("Ürün başına adet").fill("3");
    await page.getByRole("button", { name: "Önizlemeyi güncelle" }).click();
    await expect(page.locator(".retail-label")).toHaveCount(3);
    await page.goto("/products");
    await listRows(page).filter({ hasText: "Alpha product" }).locator('[data-testid="products-row-select"]').check();
    await main(page).getByTestId("products-pricing").click();
    await expect(page).toHaveURL(new RegExp(`/products/pricing\\?ids=${alphaId}$`));
    await page.goto("/products");
    const freshOwnerMain = main(page);
    await freshOwnerMain.locator('[data-testid="products-row-select"]').first().check();
    await freshOwnerMain.getByTestId("products-invert").click();
    await expect(freshOwnerMain.locator('[data-testid="products-row-select"]:checked')).toHaveCount(3);
    await freshOwnerMain.getByTestId("products-clear").click();
    await freshOwnerMain.getByRole("button", { name: /Aktifleri se/i }).click();
    await expect(freshOwnerMain.locator('[data-testid="products-row-select"]:checked')).toHaveCount(3);
    await freshOwnerMain.getByRole("button", { name: /Azalan stoklar/i }).click();
    await expect(freshOwnerMain.locator('[data-testid="products-row-select"]:checked')).toHaveCount(1);
    await freshOwnerMain.getByTestId("products-select-all").check();
    await expect(freshOwnerMain.locator('[data-testid="products-row-select"]:checked')).toHaveCount(4);
    await freshOwnerMain.getByTestId("products-bulk-edit").click();
    await freshOwnerMain.getByLabel("Minimum stok", { exact: true }).fill("7");
    await freshOwnerMain.getByRole("button", { name: "Değişiklikleri kontrol et" }).click();
    await freshOwnerMain.getByRole("button", { name: "4 ürüne uygula" }).click();
    await expect(freshOwnerMain.getByText("4 ürün başarıyla güncellendi.")).toBeVisible();
    expect((await db.query('SELECT count(*)::int AS count FROM "Product" WHERE "storeId"=$1 AND "minStock"=7', [storeId])).rows[0].count).toBe(4);
    expect((await db.query('SELECT "minStock"::text AS minimum FROM "Product" WHERE id=$1', [foreignProductId])).rows[0].minimum).not.toBe("7.000");

    await page.goto("/products");
    await filters.getByRole("combobox", { name: "Kategori filtresi" }).selectOption(otherCategoryId);
    await filters.getByRole("button", { name: "Ara", exact:true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("category")).toBe(otherCategoryId);
    await freshOwnerMain.getByRole("link", { name: "Pasif", exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("status")).toBe("passive");
    await freshOwnerMain.getByRole("button", { name: /Pasifleri seç/ }).click();
    await expect(freshOwnerMain.locator('[data-testid="products-row-select"]:checked')).toHaveCount(1);
    await freshOwnerMain.getByTestId("products-activate").click();
    await freshOwnerMain.getByRole("button", { name: "Değişiklikleri kontrol et" }).click();
    const apply = freshOwnerMain.getByRole("button", { name: "1 ürüne uygula" });
    await expect(apply).toBeDisabled();
    await freshOwnerMain.getByLabel(/KDV oranlarının doğru olduğunu onaylıyorum/).check();
    await apply.click();
    await expect(freshOwnerMain.getByText("1 ürün başarıyla güncellendi.")).toBeVisible();
    expect((await db.query('SELECT active FROM "Product" WHERE id=$1', [omegaId])).rows[0].active).toBe(true);
    await expect(freshOwnerMain.getByText("Ürün bulunamadı", { exact: true })).toBeVisible();
    await page.goto(`/products?category=${otherCategoryId}`);
    await listRows(page).filter({ hasText:"Omega product" }).getByTestId("products-row-select").check();
    await freshOwnerMain.getByTestId("products-deactivate").click();
    await freshOwnerMain.getByRole("button", { name: "Değişiklikleri kontrol et" }).click();
    await apply.click();
    await expect(freshOwnerMain.getByText("1 ürün başarıyla güncellendi.")).toBeVisible();
    expect((await db.query('SELECT active FROM "Product" WHERE id=$1', [omegaId])).rows[0].active).toBe(false);
    expect((await db.query('SELECT quantity::text AS quantity FROM "Inventory" WHERE "productId"=$1', [omegaId])).rows[0].quantity).toBe("1.000");

    cashierContext = await browser.newContext();
    const cashierPage = await cashierContext.newPage();
    await signIn(cashierPage, cashierEmail, cashierPassword);
    await cashierPage.goto("/products");
    const cashierMain = main(cashierPage);
    await expect(cashierMain.getByText("Foreign secret product")).toHaveCount(0);
    await expect(cashierMain.getByRole("columnheader", { name: /Al.*fiyat/i })).toHaveCount(0);
    await expect(cashierMain.locator('a[href="/products/new"]')).toHaveCount(0);
    await expect(cashierMain.locator(`a[href="/products/${alphaId}/edit"]`)).toHaveCount(0);
    await expect(cashierMain.locator(`a[href="/products/${alphaId}"]`)).toHaveCount(0);
    await expect(cashierMain.locator(`a[href="/products/${alphaId}/stock"]`)).toHaveCount(0);
    await expect(cashierMain.getByText("Alpha product", { exact: true })).toBeVisible();
    await cashierMain.getByTestId("products-select-all").check();
    await expect(cashierMain.getByTestId("products-activate")).toHaveCount(0);
    await expect(cashierMain.getByTestId("products-bulk-edit")).toHaveCount(0);
  } finally {
    await cashierContext?.close().catch(() => undefined);
    await db.end().catch(() => undefined);
  }
});
