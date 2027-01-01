import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("owner opens stock audit on demand, refreshes and cashier is denied", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const store = randomUUID(), foreignStore = randomUUID(), owner = randomUUID(), cashier = randomUUID();
  const productId = randomUUID(), foreignId = randomUUID(), inventoryId = randomUUID();
  const password = randomUUID() + "Aa1!";
  const name = "Stok denetim ürünü " + productId.slice(0,6);
  const foreignName = "Foreign private inventory " + foreignId;
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt") VALUES ($1,$1,now()),($2,$2,now())', [store, foreignStore]);
    const digest = await hash(password, 10);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","emailVerified","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',$4,TRUE,now()),($5,$5,$6,$3,\'CASHIER\',$4,TRUE,now())', [owner, owner+"@integration.invalid", digest, store, cashier, cashier+"@integration.invalid"]);
    await db.query('INSERT INTO "Product" (id,name,"storeId","salePrice","updatedAt") VALUES ($1,$2,$3,1,now()),($4,$5,$6,1,now())', [productId,name,store,foreignId,foreignName,foreignStore]);
    await db.query('INSERT INTO "Inventory" (id,"productId","storeId",quantity,"updatedAt") VALUES ($1,$2,$3,5,now()),($4,$5,$6,6,now())', [inventoryId,productId,store,randomUUID(),foreignId,foreignStore]);
    await db.query('INSERT INTO "StockMovement" (id,"productId","storeId",type,"quantityChange","stockBefore","stockAfter") VALUES ($1,$2,$3,\'INITIAL\',2,0,2),($4,$5,$6,\'INITIAL\',1,0,1)', [randomUUID(),productId,store,randomUUID(),foreignId,foreignStore]);

    async function login(tab: typeof page, user: string) {
      await tab.goto("/login");
      await tab.getByLabel("E-posta adresi").fill(user+"@integration.invalid");
      await tab.getByLabel("Parola").fill(password);
      await tab.getByRole("button", { name: "Giriş yap" }).click();
      await expect(tab).toHaveURL(/\/$/);
    }
    await login(page, owner);
    await page.goto("/products");
    await page.getByText("Ürün işlemleri", { exact: true }).click();
    await page.getByRole("link", { name: "Stok tutarlılık denetimi" }).click();
    await expect(page).toHaveURL(/\/products\?audit=1$/);
    await expect(page.getByRole("heading", { name: "Stok tutarlılık denetimi" })).toBeVisible();
    await expect(page.getByRole("link", { name })).toBeVisible();
    await expect(page.getByText("3,000", { exact: true })).toBeVisible();
    await expect(page.getByText(foreignName, { exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect((await db.query('SELECT quantity::text FROM "Inventory" WHERE id=$1',[inventoryId])).rows[0].quantity).toBe("5.000");
    await db.query('UPDATE "Inventory" SET quantity=2 WHERE id=$1',[inventoryId]);
    await page.getByRole("button", { name: "Yeniden tara" }).click();
    await expect(page.getByRole("link", { name })).toHaveCount(0);
    await expect(page.getByText("Yapılan kontrollerde tutarsızlık bulunmadı", { exact: true })).toBeVisible();

    const c = await browser.newContext({ baseURL: new URL(page.url()).origin });
    try {
      const tab = await c.newPage();
      await login(tab, cashier);
      await tab.goto("/products?audit=1");
      await expect(tab).toHaveURL(/\/$/);
      await expect(tab.getByRole("heading", { name: "Stok tutarlılık denetimi" })).toHaveCount(0);
    } finally { await c.close(); }
  } finally { await db.end(); }
});
