import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("measure production browser flows at the synthetic data volume", async ({ page }) => {
  test.setTimeout(240_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const password = randomUUID();
  await db.connect();
  try {
    const database = new URL(process.env.DATABASE_URL ?? "");
    if (database.hostname !== "127.0.0.1" || !/^\/akilli_bakkal_acceptance_test_[a-f0-9]{12}$/.test(database.pathname)) {
      throw new Error("Performance test requires the disposable loopback database");
    }
    await db.query('UPDATE "User" SET "passwordHash"=$1 WHERE id=\'perf-user\'', [await hash(password, 10)]);
    await db.query(`
      INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "updatedAt")
      SELECT 'inventory-' || id, id, 'perf', 100, NOW() FROM "Product" WHERE "storeId"='perf';
      INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount")
      VALUES ('perf-till','perf','perf-user',0);
      INSERT INTO "ChartOfAccount" (id,"storeId",code,name,type,"updatedAt")
      VALUES ('perf-100','perf','100','Kasa','ASSET',NOW()), ('perf-600','perf','600','Satış Gelirleri','REVENUE',NOW());
      INSERT INTO "JournalEntry" (id,"storeId","entryNumber","entryDate",description,"sourceType","sourceId",status,"postedAt","updatedAt")
      SELECT 'j' || s.id, 'perf', substring(s.id from 2)::int, s."createdAt", 'Synthetic sale', 'SALE', s.id, 'POSTED', s."createdAt", NOW()
      FROM "Sale" s WHERE s."storeId"='perf';
      INSERT INTO "JournalLine" (id,"journalEntryId","accountId",debit,credit)
      SELECT j.id || '-dr',j.id,'perf-100',62.50,0 FROM "JournalEntry" j WHERE j."storeId"='perf'
      UNION ALL SELECT j.id || '-cr',j.id,'perf-600',0,62.50 FROM "JournalEntry" j WHERE j."storeId"='perf';
      ANALYZE;
    `);
  } finally { await db.end(); }

  await page.goto("/login");
  await page.getByLabel("E-posta adresi").fill("perf@example.invalid");
  await page.getByLabel("Parola").fill(password);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page).toHaveURL(/\/$/);

  const scanner = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
  const log = (label: string, from: number, ttfbMs?: number) => {
    console.log("PERF " + JSON.stringify({ label, readyMs: Math.round(performance.now() - from), ttfbMs }));
  };
  for (let sample = 0; sample < 3; sample++) {
    for (const [label, path, ready] of [
      ["dashboard", "/", page.getByText("Toplam ürün", { exact: true }).first()],
      ["reports", "/reports", page.getByRole("heading", { name: "Satış ve İşletme Raporları" })],
      ["accounting", "/accounting", page.getByRole("heading", { name: "Muhasebe yönetimi" })],
      ["pos", "/sales", scanner],
    ] as const) {
      const start = performance.now();
      const response = await page.goto(path, { waitUntil: "domcontentloaded" });
      expect(response?.ok(), path).toBeTruthy();
      await expect(ready).toBeVisible();
      if (label === "pos") await expect(scanner).toBeEnabled();
      log(label, start, response?.request().timing().responseStart);
    }

    await expect(page.getByRole("button", { name: "Kart", exact: true })).toBeEnabled({ timeout: 30_000 });
    const list = page.getByRole("region", { name: "Ürün listesi" });
    await expect(list.getByRole("button")).toHaveCount(60);
    await page.getByRole("button", { name: "Sonraki ürünler" }).click();
    await expect(page.getByText("20000 ürün · 61–120 gösteriliyor")).toBeVisible();

    const apiStart = performance.now();
    const { apiResult, ttfbMs } = await page.evaluate(async () => {
      const request = "/api/products/search?q=Synthetic%20product%2019999";
      const response = await fetch(request);
      const apiResult = await response.json();
      const timing = performance.getEntriesByName(location.origin + request).at(-1) as PerformanceResourceTiming | undefined;
      return { apiResult, ttfbMs: timing && timing.responseStart - timing.startTime };
    });
    expect(apiResult.products[0]?.id).toBe("p19999");
    log("product-search-api", apiStart, ttfbMs);

    let start = performance.now();
    await scanner.fill("Synthetic product 19999");
    await expect(page.getByRole("button", { name: /Synthetic product 19999/ }).first()).toBeVisible();
    log("pos-product-name", start);

    start = performance.now();
    await scanner.fill("2000000019999");
    await scanner.press("Enter");
    await expect(page.getByRole("region", { name: "Satış sepeti" }).getByText("Synthetic product 19999", { exact: true }))
      .toBeVisible();
    log("pos-barcode-add", start);

    await page.getByLabel("Alınan nakit").fill("12.50");
    start = performance.now();
    const [post] = await Promise.all([
      page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === "/sales",
        { timeout: 30_000 }),
      page.getByRole("button", { name: "Satışı tamamla" }).click(),
    ]);
    await expect(page.getByRole("status").filter({ hasText: "Satış tamamlandı" })).toBeVisible();
    log("pos-sale", start, post.request().timing().responseStart);
  }
});
