import { randomUUID } from "node:crypto";
import { cpus, freemem, totalmem } from "node:os";
import { hash } from "bcryptjs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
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
    await expect(list).toHaveCount(0);
    await page.getByRole("button", { name: "Ürünlerim", exact: true }).click();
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

test("isolated POS users contend for the last item in 1, 2, 5 and 10 browser contexts", async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const database = new URL(process.env.DATABASE_URL ?? "");
  if (database.hostname !== "127.0.0.1" || !/^\/akilli_bakkal_acceptance_test_[a-f0-9]{12}$/.test(database.pathname)) {
    throw new Error("Multi-POS test requires the disposable loopback database");
  }
  const db = new Client({ connectionString: database.toString() });
  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];
  const password = randomUUID();
  await db.connect();
  try {
    expect((await db.query('SELECT count(*)::int AS count FROM "Product" WHERE "storeId"=\'perf\'')).rows[0].count).toBe(20_000);
    await db.query(`
      INSERT INTO "User" (id, "storeId", name, email, "passwordHash", role, "updatedAt")
      SELECT 'bench-user-' || n, 'perf', 'Benchmark ' || n, 'bench-' || n || '@example.invalid', $1, 'OWNER', NOW()
      FROM generate_series(1, 10) n
    `, [await hash(password, 10)]);
    await db.query(`
      INSERT INTO "Inventory" (id, "productId", "storeId", quantity, "updatedAt")
      SELECT 'inventory-' || id, id, 'perf', 1, NOW() FROM "Product"
      WHERE id IN ('p19980','p19981','p19982','p19990','p19991','p19992','p19993')
      ON CONFLICT ("productId") DO UPDATE SET quantity=1
    `);
    await db.query(`
      INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount")
      SELECT 'perf-till','perf','perf-user',0
      WHERE NOT EXISTS (SELECT 1 FROM "CashSession" WHERE "storeId"='perf' AND "closedAt" IS NULL)
    `);

    for (const [level, size] of [1, 2, 5, 10].entries()) {
      for (let index = contexts.length; index < size; index++) {
        const context = await browser.newContext({ baseURL });
        contexts.push(context);
        const page = await context.newPage();
        pages.push(page);
        await page.goto("/login");
        await page.getByLabel("E-posta adresi").fill(`bench-${index + 1}@example.invalid`);
        await page.getByLabel("Parola").fill(password);
        await page.getByRole("button", { name: "Giriş yap" }).click();
        await expect(page).toHaveURL(/\/$/);
      }
      const activePages = pages.slice(0, size);
      const product = 19990 + level;
      const prepare = async (page: Page) => {
        await page.goto("/sales");
        await expect(page.getByRole("button", { name: "Kart", exact: true })).toBeEnabled({ timeout: 30_000 });
        const scanner = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
        await scanner.fill(`20000000${product}`);
        await scanner.press("Enter");
        await expect(page.getByRole("region", { name: "Satış sepeti" }).getByText(`Synthetic product ${product}`, { exact: true })).toBeVisible();
        await page.getByLabel("Alınan nakit").fill("12.50");
      };
      for (const page of activePages) await prepare(page);
      const runnerCpu = process.cpuUsage();
      const freeBefore = freemem();
      const hostCpu = cpus().map(cpu => cpu.times);
      const results = await Promise.all(activePages.map(async page => {
        await page.evaluate(() => {
          performance.clearMarks("bench-sale-click");
          document.addEventListener("click", () => performance.mark("bench-sale-click"), { once: true, capture: true });
        });
        const clock = await page.evaluate(() => performance.timeOrigin);
        const startedAt = performance.now();
        const startedAtEpoch = Date.now();
        const [response] = await Promise.all([
          page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === "/sales"),
          page.getByRole("button", { name: "Satışı tamamla" }).click(),
        ]);
        const success = page.getByRole("status").filter({ hasText: "Satış tamamlandı" });
        const stockError = page.getByText("Stok miktarı yetersiz. Ürünleri kontrol edin.", { exact: true });
        await expect(success.or(stockError)).toBeVisible({ timeout: 30_000 });
        const client = await page.evaluate(() => {
          const click = performance.getEntriesByName("bench-sale-click").at(-1)?.startTime;
          const requests = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
          const phases = Object.fromEntries(performance.getEntriesByType("mark")
            .filter(entry => entry.name.startsWith("pos-checkout:") && click !== undefined && entry.startTime >= click)
            .map(entry => [entry.name.slice("pos-checkout:".length), Math.round(entry.startTime - click!)]));
          return {
            click, phases,
            sinceClickMs: click === undefined ? undefined : performance.now() - click,
            requestsSinceClick: click === undefined ? undefined : requests.filter(entry => entry.startTime >= click)
              .reduce((counts, entry) => {
                counts[entry.initiatorType] = (counts[entry.initiatorType] ?? 0) + 1;
                return counts;
              }, {} as Record<string, number>),
          };
        });
        const readyMs = Math.round(performance.now() - startedAt);
        // Some streamed responses can outlive visible UI readiness. Never block
        // the financial assertions for an optional response-end diagnostic.
        // Incomplete timing fields are reported as absent.
        const timing = response.request().timing();
        const clickEpoch = client.click === undefined ? undefined : clock + client.click;
        const readyEpoch = clickEpoch === undefined || client.sinceClickMs === undefined ? undefined : clickEpoch + client.sinceClickMs;
        const responseEndEpoch = timing.responseEnd >= 0 ? timing.startTime + timing.responseEnd : undefined;
        return { success: await success.isVisible(), readyMs,
          dispatchMs: clickEpoch === undefined ? undefined : Math.round(clickEpoch - startedAtEpoch),
          sinceClickMs: client.sinceClickMs, requestsSinceClick: client.requestsSinceClick, checkoutPhasesMs: client.phases,
          ttfbMs: timing.responseStart,
          requestDurationMs: timing.responseEnd >= 0 ? timing.responseEnd : undefined,
          clickToRequestMs: clickEpoch === undefined ? undefined : Math.round(timing.startTime - clickEpoch),
          responseEndToReadyMs: readyEpoch === undefined || responseEndEpoch === undefined ? undefined : Math.round(readyEpoch - responseEndEpoch) };
      }));
      expect(results.filter(result => result.success)).toHaveLength(1);
      console.log("MULTI_POS " + JSON.stringify({ size, results }));
      const hostDelta = cpus().reduce((sums, cpu, index) => {
        for (const key of Object.keys(cpu.times) as (keyof typeof cpu.times)[]) sums[key] += cpu.times[key] - hostCpu[index][key];
        return sums;
      }, { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 });
      console.log("MULTI_POS_RESOURCES " + JSON.stringify({ size, runnerCpu: process.cpuUsage(runnerCpu),
        runnerRssBytes: process.memoryUsage.rss(), totalRamBytes: totalmem(), freeBefore, freeAfter: freemem(), hostDelta }));
      for (const [index, result] of results.entries()) {
        if (result.success) continue;
        const page = activePages[index];
        page.once("dialog", dialog => dialog.accept());
        await page.getByRole("button", { name: "Sepeti temizle" }).click();
        await expect(page.getByRole("button", { name: "Sepeti temizle" })).toHaveCount(0);
      }
      const posted = await db.query(`
        SELECT (SELECT quantity::int FROM "Inventory" WHERE "productId"=$1) AS stock,
          count(DISTINCT s.id)::int AS sales, count(DISTINCT m.id)::int AS cash,
          count(DISTINCT j.id)::int AS journals, count(DISTINCT sm.id)::int AS movements
        FROM "Sale" s JOIN "SaleItem" i ON i."saleId"=s.id
        LEFT JOIN "CashMovement" m ON m."saleId"=s.id
        LEFT JOIN "JournalEntry" j ON j."sourceId"=s.id AND j."storeId"=s."storeId" AND j."sourceType"='SALE'
        LEFT JOIN "StockMovement" sm ON sm."productId"=i."productId" AND sm."storeId"=s."storeId" AND sm.type='SALE'
        WHERE i."productId"=$1 AND s."userId" LIKE 'bench-user-%'
      `, [`p${product}`]);
      expect(posted.rows).toEqual([{ stock: 0, sales: 1, cash: 1, journals: 1, movements: 1 }]);
    }

    await db.query(`INSERT INTO "Customer" (id, "storeId", name, "updatedAt")
      VALUES ('bench-customer', 'perf', 'Kasa Senaryo Müşterisi', NOW())`);
    const methods = ["Kart", "Çoklu ödeme", "Veresiye"];
    for (const [index, method] of methods.entries()) {
      const page = pages[index];
      await page.goto("/sales");
      const scanner = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
      await scanner.fill(`20000000${19980 + index}`);
      await scanner.press("Enter");
      await expect(page.getByRole("region", { name: "Satış sepeti" })
        .getByText(`Synthetic product ${19980 + index}`, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: method, exact: true }).click();
      if (method === "Çoklu ödeme") {
        await page.getByLabel("Nakit ödeme tutarı").fill("5.00");
        await page.getByLabel("Kart ödeme tutarı").fill("7.50");
        await page.getByLabel("Alınan nakit").fill("5.00");
      }
      if (method === "Veresiye") {
        await page.getByPlaceholder("Müşteri adının en az 2 harfini yazın").fill("Kasa Senaryo");
        await page.getByRole("button", { name: "Kasa Senaryo Müşterisi", exact: true }).click();
      }
    }
    await Promise.all(methods.map(async (method, index) => {
      const page = pages[index];
      await page.getByRole("button", { name: "Satışı tamamla" }).click();
      if (method !== "Veresiye") await page.getByRole("button", { name: "Harici ödemeyi aldım, satışı kaydet" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Satış tamamlandı" })).toBeVisible({ timeout: 30_000 });
    }));
    const payments = await db.query(`
      SELECT s."paymentMethod"::text AS method, inventory.quantity::int AS stock,
        (SELECT count(*)::int FROM "CashMovement" WHERE "saleId"=s.id) AS cash,
        (SELECT count(*)::int FROM "StockMovement" WHERE "saleId"=s.id) AS movements,
        (SELECT sum(line.debit-line.credit)::text FROM "JournalEntry" j
          JOIN "JournalLine" line ON line."journalEntryId"=j.id WHERE j."sourceId"=s.id AND j."sourceType"='SALE') AS difference
      FROM "Sale" s JOIN "SaleItem" item ON item."saleId"=s.id
      JOIN "Inventory" inventory ON inventory."productId"=item."productId"
      WHERE s."storeId"='perf' AND s."userId" LIKE 'bench-user-%' AND item."productId" IN ('p19980','p19981','p19982')
      ORDER BY method
    `);
    expect(payments.rows).toEqual([
      { method: "CARD", stock: 0, cash: 1, movements: 1, difference: "0.00" },
      { method: "CREDIT", stock: 0, cash: 0, movements: 1, difference: "0.00" },
      { method: "MIXED", stock: 0, cash: 2, movements: 1, difference: "0.00" },
    ]);
    expect((await db.query('SELECT balance::text FROM "Customer" WHERE id=\'bench-customer\'')).rows).toEqual([{ balance: "12.50" }]);

    const creditSale = (await db.query<{ id: string }>(
      'SELECT id FROM "Sale" WHERE "customerId"=\'bench-customer\' AND "storeId"=\'perf\'',
    )).rows[0];
    const returnForms = [];
    for (const page of pages) {
      await page.goto(`/sales/history?q=${encodeURIComponent(creditSale.id)}`);
      const form = page.locator("form").filter({ has: page.locator(`input[name=saleId][value="${creditSale.id}"]`) })
        .filter({ has: page.getByRole("button", { name: "İadeyi kaydet", includeHidden: true }) });
      await form.locator("..").locator("summary").click();
      await form.getByLabel("Synthetic product 19982 iade miktarı").fill("1");
      returnForms.push({ page, form });
    }
    const returned = await Promise.all(returnForms.map(async ({ page, form }) => {
      await form.getByRole("button", { name: "İadeyi kaydet" }).click();
      await expect(page).toHaveURL(/[?&](reversed=|error=sale)/, { timeout: 30_000 });
      return new URL(page.url()).searchParams.has("reversed");
    }));
    expect(returned.filter(Boolean)).toHaveLength(1);
    const refund = await db.query(`
      SELECT (SELECT balance::text FROM "Customer" WHERE id='bench-customer') AS balance,
        (SELECT quantity::int FROM "Inventory" WHERE "productId"='p19982') AS stock,
        count(DISTINCT r.id)::int AS returns, count(DISTINCT m.id)::int AS cash,
        count(DISTINCT j.id)::int AS journals, COALESCE(sum(l.debit-l.credit),0)::text AS difference
      FROM "SaleReturn" r
      LEFT JOIN "CashMovement" m ON m."saleReturnId"=r.id
      LEFT JOIN "JournalEntry" j ON j."sourceId"=r.id AND j."sourceType"='SALE_RETURN'
      LEFT JOIN "JournalLine" l ON l."journalEntryId"=j.id
      WHERE r."saleId"=$1
    `, [creditSale.id]);
    expect(refund.rows).toEqual([{ balance: "0.00", stock: 1, returns: 1, cash: 0, journals: 1, difference: "0.00" }]);
  } finally {
    try {
      // Playwright publishes per-context traces while closing. Do not have ten tracing writers close at once.
      for (const context of contexts) await context.close();
    } finally {
      await db.end();
    }
  }
});
