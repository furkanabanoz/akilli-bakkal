import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("workspace route permissions and catalog scope follow the signed-in role and store", async ({ browser, baseURL }) => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const store = randomUUID();
  const foreign = randomUUID();
  const password = randomUUID();
  const roles = ["OWNER", "MANAGER", "CASHIER"] as const;
  await db.connect();
  try {
    const passwordHash = await hash(password, 10);
    for (const id of [store, foreign]) {
      await db.query('INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1,$1,NOW())', [id]);
      await db.query('INSERT INTO "Product" (id, "storeId", name, "salePrice", "updatedAt") VALUES ($1,$1,$1,12.50,NOW())', [id]);
      await db.query('INSERT INTO "ProductBarcode" (id,"productId","storeId",barcode) VALUES ($1,$1,$1,$1)', [id]);
    }
    for (const role of roles) {
      const email = `${role.toLowerCase()}-${store}@integration.invalid`;
      await db.query(
        'INSERT INTO "User" (id, name, email, "passwordHash", role, "emailVerified", "storeId", "updatedAt") VALUES ($1,$1,$1,$2,$3,TRUE,$4,NOW())',
        [email, passwordHash, role, store],
      );
      const context = await browser.newContext({ baseURL });
      try {
        expect((await context.request.get("/api/offline/catalog")).status()).toBe(401);
        const page = await context.newPage();
        await page.goto("/login");
        await page.getByLabel("E-posta adresi").fill(email);
        await page.getByLabel("Parola").fill(password);
        await page.getByRole("button", { name: "Giriş yap" }).click();
        await expect(page).toHaveURL(/\/$/);
        for (const path of ["/staff", "/accounting/backups", "/accounting", "/reports", "/sales"]) {
          const allowed = path === "/sales" || role === "OWNER" ||
            (role === "MANAGER" && ["/accounting", "/reports"].includes(path));
          await page.goto(path);
          await expect(page).toHaveURL(new URL(allowed ? path : "/", baseURL).toString());
        }
        const catalog = await context.request.get("/api/offline/catalog");
        expect(catalog.ok()).toBe(true);
        const payload = await catalog.json();
        expect(payload.products.map((product: { id: string }) => product.id)).toEqual([store]);
        const search = (value: string) => context.request.get(`/api/products/search?by=barcode&q=${value}`);
        if (role === "CASHIER") {
          expect((await search(store)).status()).toBe(403);
        } else {
          const own = await search(store);
          expect(own.ok()).toBe(true);
          expect(await own.json()).toMatchObject({ products: [{ id: store }] });
          expect(await (await search(foreign)).json()).toEqual({ products: [] });
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await db.end();
  }
});
