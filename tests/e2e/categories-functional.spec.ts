import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("category forms, search, tenant scope and deletion rules", async ({ page }) => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const email = `${storeId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const foreignCategoryId = randomUUID();

  const categoryArticle = (name: string) =>
    page.locator("article").filter({
      has: page.getByRole("heading", { name, exact: true }),
    });

  const categoryRows = async () =>
    (await db.query(
      'SELECT id, name, "storeId" FROM "Category" WHERE "storeId" = $1 ORDER BY name',
      [storeId],
    )).rows;

  const expectStats = async (values: [number, number, number, number]) => {
    await expect(page.locator("dl").first().locator("dd")).toHaveText(values.map(String));
  };

  const signIn = async () => {
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW()), ($3, $4, NOW())',
      [storeId, "Category E2E store", foreignStoreId, "Foreign category store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', $5, NOW())',
      [storeId, "Category E2E owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW())',
      [foreignCategoryId, "Foreign secret category", foreignStoreId],
    );

    await signIn();
    await page.goto("/categories");

    await expect(page.getByText("Henüz kategori oluşturulmamış.")).toBeVisible();
    await expect(page.getByRole("link", { name: "İlk kategorini oluştur" })).toHaveAttribute(
      "href",
      "#kategori-ekle",
    );
    await expect(page.getByText("Foreign secret category")).toHaveCount(0);
    await expectStats([0, 0, 0, 0]);

    const backLink = page.locator('main[data-ui-page="admin"] > header a[href="/products"]');
    await expect(backLink).toHaveCount(1);
    await backLink.click();
    await expect(page).toHaveURL(/\/products$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/categories$/);

    const newCategory = page.getByLabel("Yeni kategori adı");
    await newCategory.fill("Süt Ürünleri");
    await page.getByRole("button", { name: "Kategori ekle" }).click();
    await expect(page).toHaveURL(/\/categories\?created=1$/);
    await expect(page.locator('main[data-ui-page="admin"]').getByRole("status")).toContainText("Yeni kategori başarıyla oluşturuldu.");
    expect(await categoryRows()).toEqual([
      expect.objectContaining({ id: expect.any(String), name: "Süt Ürünleri", storeId }),
    ]);

    await page.goto("/categories");
    await newCategory.fill("Süt Ürünleri");
    await page.getByRole("button", { name: "Kategori ekle" }).click();
    await expect(page).toHaveURL(/\/categories\?error=duplicate$/);
    await expect(page.locator('main[data-ui-page="admin"]').getByRole("alert")).toContainText("Bu isimde bir kategori zaten mevcut.");
    expect((await db.query('SELECT count(*)::int AS count FROM "Category" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ count: 1 }]);

    await page.goto("/categories");
    await newCategory.evaluate((input) => input.removeAttribute("minlength"));
    await newCategory.fill("A");
    await page.getByRole("button", { name: "Kategori ekle" }).click();
    await expect(page).toHaveURL(/\/categories\?error=validation$/);
    await expect(page.locator('main[data-ui-page="admin"]').getByRole("alert")).toContainText("2 ile 80 karakter");
    expect(await categoryRows()).toHaveLength(1);
    await expectStats([1, 0, 0, 0]);

    await page.goto("/categories");
    await newCategory.fill("Temizlik");
    await page.getByRole("button", { name: "Kategori ekle" }).click();
    await expect(page).toHaveURL(/\/categories\?created=1$/);
    expect((await categoryRows()).map((row) => row.name)).toEqual(["Süt Ürünleri", "Temizlik"]);

    await page.goto("/categories");
    const search = page.getByRole("searchbox", { name: "Kategori adına göre ara" });
    await search.fill("süt");
    await page.getByRole("button", { name: "Ara", exact: true }).click();
    await expect(page).toHaveURL(/\/categories\?q=s%C3%BCt$/);
    await expectStats([2, 0, 0, 0]);
    await expect(page.getByText("1 / 2 kategori")).toBeVisible();
    await expect(categoryArticle("Süt Ürünleri")).toBeVisible();
    await expect(categoryArticle("Temizlik")).toHaveCount(0);
    await page.getByRole("link", { name: "Temizle" }).click();
    await expect(page).toHaveURL(/\/categories$/);
    await expect(categoryArticle("Süt Ürünleri")).toBeVisible();
    await expect(categoryArticle("Temizlik")).toBeVisible();

    const milk = categoryArticle("Süt Ürünleri");
    await search.fill("does-not-exist");
    await page.getByRole("button", { name: "Ara", exact: true }).click();
    await expect(page).toHaveURL(/\/categories\?q=does-not-exist$/);
    await expect(page.getByRole("heading", { name: /Aramana uygun kategori/ })).toBeVisible();
    await expect(page.getByText("0 / 2 kategori")).toBeVisible();
    await page.locator('form[action="/categories"]').getByRole("link", { name: "Temizle" }).click();
    await expect(page).toHaveURL(/\/categories$/);
    await expectStats([2, 0, 0, 0]);

    await milk.locator("summary").click();
    await milk.locator('input[name="name"]').fill("Süt ve Kahve");
    await milk.getByRole("button", { name: "Kaydet" }).click();
    await expect(page).toHaveURL(/\/categories\?updated=1$/);
    await expect(page.locator('main[data-ui-page="admin"]').getByRole("status")).toContainText("Kategori bilgileri başarıyla güncellendi.");
    expect(await db.query('SELECT name, "storeId" FROM "Category" WHERE id = (SELECT id FROM "Category" WHERE "storeId" = $1 AND name = $2)', [storeId, "Süt ve Kahve"]).then(result => result.rows))
      .toEqual([{ name: "Süt ve Kahve", storeId }]);

    await page.goto("/categories");
    const renamed = categoryArticle("Süt ve Kahve");
    await renamed.locator("summary").click();
    await renamed.locator('input[name="name"]').fill("Temizlik");
    await renamed.getByRole("button", { name: "Kaydet" }).click();
    await expect(page).toHaveURL(/\/categories\?error=duplicate$/);
    expect((await categoryRows()).map((row) => row.name)).toEqual(["Süt ve Kahve", "Temizlik"]);

    await page.goto("/categories");
    const protectedCategory = categoryArticle("Temizlik");
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", "categoryId", "salePrice", "updatedAt") VALUES ($1, $2, $3, (SELECT id FROM "Category" WHERE "storeId" = $3 AND name = $4), 10, NOW())',
      [randomUUID(), "Category-bound product", storeId, "Temizlik"],
    );
    await page.reload();
    await protectedCategory.locator("summary").click();
    await expect(protectedCategory.getByText("Ürün bağlı olduğu için bu kategori silinemez.")).toBeVisible();
    await expect(protectedCategory.getByRole("button", { name: /Kategoriyi sil/ })).toHaveCount(0);
    await protectedCategory.getByRole("link", { name: /Temizlik/ }).click();
    await expect(page).toHaveURL(/\/products\?category=/);
    await expect(page.getByRole("region", { name: "Ürün sonuçları" })).toContainText("Category-bound product");
    await page.getByRole("link", { name: "Ürün ekle", exact: true }).click();
    await expect(page.getByLabel("Kategori", { exact: true })).not.toHaveValue("");
    await page.goto("/categories");
    expect((await db.query('SELECT count(*)::int AS count FROM "Product" WHERE "storeId" = $1 AND "categoryId" = (SELECT id FROM "Category" WHERE "storeId" = $1 AND name = $2)', [storeId, "Temizlik"])).rows)
      .toEqual([{ count: 1 }]);

    await page.goto("/categories");
    await newCategory.fill("Silinecek");
    await page.getByRole("button", { name: "Kategori ekle" }).click();
    await expect(page).toHaveURL(/\/categories\?created=1$/);
    await page.goto("/categories");
    const deletable = categoryArticle("Silinecek");
    await deletable.locator("summary").click();
    await deletable.getByRole("button", { name: /Kategoriyi sil/ }).click();
    await expect(page).toHaveURL(/\/categories\?deleted=1$/);
    await expect(page.locator('main[data-ui-page="admin"]').getByRole("status")).toContainText("Boş kategori başarıyla silindi.");
    expect((await db.query('SELECT count(*)::int AS count FROM "Category" WHERE "storeId" = $1 AND name = $2', [storeId, "Silinecek"])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto("/categories");
    const localCategory = categoryArticle("Süt ve Kahve");
    await localCategory.locator("summary").click();
    const localUpdateForm = localCategory.locator("form").filter({ hasText: "Kaydet" });
    await localUpdateForm.locator('input[name="categoryId"]').evaluate((input, id) => {
      (input as HTMLInputElement).value = String(id);
    }, foreignCategoryId);
    await localUpdateForm.locator('input[name="name"]').fill("Hijacked local category");
    await localUpdateForm.getByRole("button", { name: "Kaydet" }).click();
    await expect(page).toHaveURL(/\/categories\?error=notfound$/);
    expect((await db.query('SELECT name, "storeId" FROM "Category" WHERE id = $1', [foreignCategoryId])).rows)
      .toEqual([{ name: "Foreign secret category", storeId: foreignStoreId }]);
    expect((await db.query('SELECT name FROM "Category" WHERE "storeId" = $1 ORDER BY name', [storeId])).rows)
      .toEqual([{ name: "Süt ve Kahve" }, { name: "Temizlik" }]);

    await page.goto("/categories");
    await newCategory.fill("Delete probe");
    await page.getByRole("button", { name: "Kategori ekle" }).click();
    await expect(page).toHaveURL(/\/categories\?created=1$/);
    await page.goto("/categories");
    const deleteProbe = categoryArticle("Delete probe");
    await deleteProbe.locator("summary").click();
    const deleteForm = deleteProbe.locator("form").filter({ hasText: "Kategoriyi sil" });
    await deleteForm.locator('input[name="categoryId"]').evaluate((input, id) => {
      (input as HTMLInputElement).value = String(id);
    }, foreignCategoryId);
    await deleteForm.getByRole("button", { name: /Kategoriyi sil/ }).click();
    await expect(page).toHaveURL(/\/categories\?error=notfound$/);
    expect((await db.query('SELECT name, "storeId" FROM "Category" WHERE id = $1', [foreignCategoryId])).rows)
      .toEqual([{ name: "Foreign secret category", storeId: foreignStoreId }]);
    expect((await db.query('SELECT name FROM "Category" WHERE "storeId" = $1 ORDER BY name', [storeId])).rows)
      .toEqual([{ name: "Delete probe" }, { name: "Süt ve Kahve" }, { name: "Temizlik" }]);
    await page.goto("/categories");
    await expectStats([3, 1, 0, 1]);
    await page.locator('main[data-ui-page="admin"] > header').getByRole("button").click();
    await expect(page).toHaveURL(/\/login$/);
  } finally {
    await db.end();
  }
});
