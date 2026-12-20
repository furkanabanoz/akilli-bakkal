import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("workspace route permissions and catalog scope follow the signed-in role and store", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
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
      await db.query('INSERT INTO "Customer" (id,"storeId",name,"updatedAt") VALUES ($1,$1,$1,NOW())', [id]);
      await db.query('INSERT INTO "Supplier" (id,"storeId",name,"updatedAt") VALUES ($1,$1,$1,NOW())', [id]);
    }
    for (const role of roles) {
      const email = `${role.toLowerCase()}-${store}@integration.invalid`;
      await db.query(
        'INSERT INTO "User" (id, name, email, "passwordHash", role, "emailVerified", "storeId", "updatedAt") VALUES ($1,$1,$1,$2,$3,TRUE,$4,NOW())',
        [email, passwordHash, role, store],
      );
      if (role === "OWNER") {
        await db.query('INSERT INTO "Sale" (id,"storeId","userId","paymentMethod",total,subtotal) VALUES ($1,$1,$2,\'CASH\',1,1)',
          [store, email]);
        await db.query('INSERT INTO "StockCount" (id,"storeId","createdById",title,"updatedAt") VALUES ($1,$1,$2,$1,NOW())', [store, email]);
      }
      const context = await browser.newContext({ baseURL });
      try {
        const range = "from=2026-12-01&to=2026-12-31";
        const exports = ["/accounting/books", "/accounting/trial-balance",
          `/customers/${store}/statement`, `/suppliers/${store}/statement`, `/products/counts/${store}/export`];
        const requests = [
          ["/api/offline/catalog", "GET"],
          ["/api/customers/search?q=xx", "GET"],
          ["/api/products/search?q=xx", "GET"],
          ["/api/purchases/products/search?q=xx", "GET"],
          ["/api/sales/campaign-offer", "POST"],
          ["/api/offline/sales", "POST"],
          [`/reports/export?${range}`, "GET"],
        ] as const;
        const assertSessionDenied = async () => {
          for (const [url, method] of requests) {
            const response = await context.request.fetch(url, { method, ...(method === "POST" ? { data: {} } : {}) });
            expect(response.status(), url).toBe(401);
          }
          for (const path of exports) {
            const response = await context.request.get(`${path}?${range}`, { maxRedirects: 0 });
            expect(response.status(), path).toBe(307);
            expect(response.headers().location).toBe("/login");
          }
        };
        if (role === "OWNER") {
          await assertSessionDenied();
          for (const path of ["/api/offline/device-status", "/api/offline/sealed-sales"]) {
            expect((await context.request.post(path, { data: {} })).status(), path).toBe(400);
          }
          for (const path of ["/api/barkodoku/search", "/api/nekaca/search"]) {
            expect((await context.request.get(path)).status(), path).toBe(400);
          }
          expect((await context.request.get("/api/pos-health")).status()).toBe(204);
          expect((await context.request.get("/api/auth/session")).ok()).toBe(true);
        }
        const page = await context.newPage();
        await page.goto("/login");
        await page.getByLabel("E-posta adresi").fill(email);
        await page.getByLabel("Parola").fill(password);
        await page.getByRole("button", { name: "Giriş yap" }).click();
        await expect(page).toHaveURL(/\/$/);
        const ownerOnly = ["/staff", "/accounting/backups"];
        const managerRoutes = ["/accounting", "/reports", "/cash/plan", "/insights", "/categories", "/customers",
          `/customers/${store}`, "/suppliers", `/suppliers/${store}`, "/purchases", "/purchases/orders",
          "/pos-devices/history", "/products/new", "/products/import", "/products/analysis", "/products/labels",
          "/products/counts", `/products/counts/${store}`, "/products/campaigns", "/products/pricing",
          `/products/${store}`, `/products/${store}/edit`, `/products/${store}/stock`,
          `/products/${store}/packages`, `/products/${store}/supplier-prices`];
        const sharedRoutes = ["/", "/sales", "/sales/history", `/sales/history/${store}`, "/cash", "/products"];
        for (const path of [...ownerOnly, ...managerRoutes, ...sharedRoutes]) {
          const allowed = sharedRoutes.includes(path) || role === "OWNER" ||
            (role === "MANAGER" && managerRoutes.includes(path));
          const response = await page.goto(path);
          await expect(page).toHaveURL(new URL(allowed ? path : "/", baseURL).toString());
          expect(response?.ok(), path).toBe(true);
        }
        for (const path of ["/offline-setup", "/pos-devices", "/pos-offline"]) {
          await page.goto(path);
          await expect(page).toHaveURL(new URL("/sales", baseURL).toString());
        }
        if (role !== "CASHIER") {
          for (const path of [`/products/${foreign}`, `/customers/${foreign}`, `/suppliers/${foreign}`]) {
            await page.goto(path);
            // Next can stream the not-found UI after the HTTP response has started.
            await expect(page.getByRole("heading", { name: "404", exact: true }), path).toBeVisible();
          }
        }
        const catalog = await context.request.get("/api/offline/catalog");
        expect(catalog.ok()).toBe(true);
        const payload = await catalog.json();
        expect(payload.products.map((product: { id: string }) => product.id)).toEqual([store]);
        const search = (value: string) => context.request.get(`/api/products/search?by=barcode&q=${value}`);
        expect((await context.request.get("/api/pos-health")).status()).toBe(204);
        expect((await context.request.get("/api/customers/search?q=xx")).status()).toBe(200);
        expect((await context.request.get("/api/purchases/products/search?q=xx")).status()).toBe(role === "CASHIER" ? 401 : 200);
        expect((await context.request.post("/api/sales/campaign-offer", { data: {} })).status()).toBe(400);
        expect((await context.request.post("/api/offline/sales", { data: {} })).status()).toBe(400);
        expect((await context.request.get(`/reports/export?${range}`)).status()).toBe(role === "CASHIER" ? 401 : 200);
        for (const path of exports) {
          const response = await context.request.get(`${path}?${range}`, { maxRedirects: 0 });
          if (role === "CASHIER") {
            expect(response.status(), path).toBe(307);
          } else {
            expect(response.ok(), path).toBe(true);
          }
        }
        if (role === "CASHIER") {
          expect((await search(store)).status()).toBe(403);
        } else {
          const own = await search(store);
          expect(own.ok()).toBe(true);
          expect(await own.json()).toMatchObject({ products: [{ id: store }] });
          expect(await (await search(foreign)).json()).toEqual({ products: [] });
        }
        await db.query('UPDATE "User" SET "authVersion"="authVersion"+1 WHERE id=$1', [email]);
        await assertSessionDenied();
      } finally {
        await context.close();
      }
    }
  } finally {
    await db.end();
  }
});
