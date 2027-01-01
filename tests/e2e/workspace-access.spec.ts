import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { encode } from "next-auth/jwt";

for (const shardRole of ["OWNER", "MANAGER", "CASHIER"] as const) {
for (const scope of ["access", "assistant", "purchase"] as const) {
if (scope === "purchase" && shardRole !== "OWNER") continue;
if (scope === "assistant" && shardRole === "CASHIER") continue;
test(`workspace ${shardRole} ${scope}: permissions and tenant scope`, async ({ browser, baseURL }, testInfo) => {
  test.setTimeout(scope === "access" ? 180_000 : 240_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const store = randomUUID();
  const foreign = randomUUID();
  const password = randomUUID();
  const roles = [shardRole];
  const denied = new Map<string, number>();
  await db.connect();
  try {
    const passwordHash = await hash(password, 10);
    for (const id of [store, foreign]) {
      await db.query('INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1,$2,NOW())', [id, id === store ? "Test Mağazası" : "Diğer Mağaza"]);
      await db.query('INSERT INTO "Product" (id, "storeId", name, "salePrice", "updatedAt") VALUES ($1,$1,$1,12.50,NOW())', [id]);
      await db.query('INSERT INTO "ProductBarcode" (id,"productId","storeId",barcode) VALUES ($1,$1,$1,$1)', [id]);
      await db.query('INSERT INTO "Customer" (id,"storeId",name,"updatedAt") VALUES ($1,$1,$1,NOW())', [id]);
      await db.query('INSERT INTO "Supplier" (id,"storeId",name,"updatedAt") VALUES ($1,$1,$1,NOW())', [id]);
    }
    for (const role of roles) {
      const email = `${role.toLowerCase()}-${store}@integration.invalid`;
      await db.query(
        'INSERT INTO "User" (id, name, email, "passwordHash", role, "emailVerified", "storeId", "updatedAt") VALUES ($1,$5,$1,$2,$3,TRUE,$4,NOW())',
        [email, passwordHash, role, store, role === "OWNER" ? "Deniz" : role === "MANAGER" ? "Ece" : "Mert"],
      );
      {
        await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$1,$2,150)', [store, email]);
        await db.query('INSERT INTO "Sale" (id,"storeId","userId","paymentMethod",total,subtotal) VALUES ($1,$1,$2,\'CASH\',1,1)',
          [store, email]);
        await db.query('INSERT INTO "SaleItem" (id,"saleId","productId","productName",quantity,"unitPrice","lineTotal","costAmount") VALUES ($1,$1,$1,$1,1,1,1,0.40)', [store]);
        // Purchase forecasts need 35+ complete days. Keep the small-sample
        // analytics scenario independent of the purchase history.
        const saleDays = scope === "purchase"
          ? Array.from({ length: 36 }, (_, index) => 36 - index)
          : [34, 5];
        const openingStock = saleDays.length + 1;
        await db.query(`UPDATE "Product" SET "createdAt"=NOW()-interval '40 days',"vatRate"=20 WHERE id=$1`, [store]);
        await db.query(`INSERT INTO "Inventory" (id,"productId","storeId",quantity,"updatedAt") VALUES ($1,$1,$1,0,NOW())`, [store]);
        await db.query(`INSERT INTO "StockMovement" (id,"productId","storeId",type,"quantityChange","stockBefore","stockAfter","createdAt")
          VALUES ($1,$2,$2,'INITIAL',$3,0,$3,NOW()-interval '37 days')`, [randomUUID(), store, openingStock]);
        for (const [index, days] of saleDays.entries()) {
          const saleId = randomUUID();
          await db.query(`INSERT INTO "Sale" (id,"storeId","userId","customerId","paymentMethod",total,subtotal,"createdAt")
            VALUES ($1,$2,$3,$4,'CASH',1,1,NOW()-$5::int * interval '1 day')`,
          [saleId, store, email, days === 5 ? store : null, days]);
          await db.query('INSERT INTO "SaleItem" (id,"saleId","productId","productName",quantity,"unitPrice","lineTotal","costAmount") VALUES ($1,$1,$2,$2,1,1,1,0.40)', [saleId, store]);
          await db.query(`INSERT INTO "StockMovement" (id,"productId","storeId","saleId",type,"quantityChange","stockBefore","stockAfter","createdAt")
            SELECT $1,"storeId","storeId",id,'SALE',-1,$2,$3,"createdAt" FROM "Sale" WHERE id=$4`,
          [randomUUID(), openingStock - index, openingStock - index - 1, saleId]);
        }
        await db.query(`INSERT INTO "StockMovement" (id,"productId","storeId","saleId",type,"quantityChange","stockBefore","stockAfter","createdAt")
          VALUES ($1,$2,$2,$2,'SALE',-1,1,0,NOW())`, [randomUUID(), store]);
        await db.query('UPDATE "Supplier" SET balance=100 WHERE id=$1 AND "storeId"=$1', [store]);
        const purchase = randomUUID();
        await db.query(`INSERT INTO "Purchase" (id,"storeId","supplierId","userId",total,"dueDate")
          VALUES ($1,$2,$2,$3,100,NOW()+interval '2 days')`, [purchase, store, email]);
        await db.query(`INSERT INTO "SupplierLedgerEntry" (id,"storeId","supplierId","purchaseId",type,amount,"balanceAfter")
          VALUES ($1,$2,$2,$3,'PURCHASE',100,100)`, [randomUUID(), store, purchase]);
        await db.query(`INSERT INTO "PurchaseItem" (id,"purchaseId","productId","productName",unit,quantity,"unitCost","lineTotal","netAmount","vatRate")
          VALUES ($1,$2,$3,$3,'PIECE',1,10,12,10,20)`, [randomUUID(), purchase, store]);
        await db.query('INSERT INTO "StockCount" (id,"storeId","createdById",title,"updatedAt") VALUES ($1,$1,$2,$1,NOW())', [store, email]);
        await db.query(`INSERT INTO "StockCountLine" (id,"stockCountId","productId","expectedQuantity","updatedAt")
          VALUES ($1,$1,$1,1,NOW()), ($2,$1,$2,1,NOW())`, [store, foreign]);
      }
      const context = await browser.newContext({ baseURL });
      context.setDefaultTimeout(15_000);
      context.setDefaultNavigationTimeout(30_000);
      try {
        const range = "from=2026-12-01&to=2026-12-31";
        const exports = ["/accounting/books", "/accounting/trial-balance",
          `/customers/${store}/statement`, `/suppliers/${store}/statement`, `/products/counts/${store}/export`];
        const requests = [
          ["/api/barkodoku/search", "GET"],
          ["/api/offline/catalog", "GET"],
          ["/api/customers/search?q=xx", "GET"],
          ["/api/products/search?q=xx", "GET"],
          ["/api/purchases/products/search?q=xx", "GET"],
          ["/api/sales/campaign-offer", "POST"],
          ["/api/offline/sales", "POST"],
          [`/reports/export?${range}`, "GET"],
        ] as const;
        const assertSessionDenied = async (label: string) => {
          for (const [url, method] of requests) {
            if (process.env.DEBUG_WORKSPACE_MATRIX === "1") console.log(`WORKSPACE_DENIED_REQUEST label=${label} method=${method} url=${url}`);
            const response = await context.request.fetch(url, { method, ...(method === "POST" ? { data: {} } : {}) });
            expect(response.status(), url).toBe(401);
            denied.set(label, (denied.get(label) ?? 0) + 1);
          }
          for (const path of exports) {
            if (process.env.DEBUG_WORKSPACE_MATRIX === "1") console.log(`WORKSPACE_DENIED_EXPORT label=${label} path=${path}`);
            const response = await context.request.get(`${path}?${range}`, { maxRedirects: 0 });
            expect(response.status(), path).toBe(307);
            expect(response.headers().location).toBe("/login");
            denied.set(label, (denied.get(label) ?? 0) + 1);
          }
        };
        if (role === "OWNER") {
          await assertSessionDenied("anonymous");
          for (const path of ["/api/offline/device-status", "/api/offline/sealed-sales"]) {
            expect((await context.request.post(path, { data: {} })).status(), path).toBe(400);
          }
          expect((await context.request.get("/api/nekaca/search")).status()).toBe(400);
          expect((await context.request.get("/api/nekaca/search?q=" + "a".repeat(121))).status()).toBe(400);
          expect((await context.request.get("/api/pos-health")).status()).toBe(204);
          expect((await context.request.get("/api/auth/session")).ok()).toBe(true);
        }
        const page = await context.newPage();
        const revealPanel = async (id: string) => {
          const panel = page.locator(`#${id}`);
          if (await panel.getAttribute("open") === null) await panel.locator(":scope > summary").click();
        };
        await page.goto("/login");
        await page.getByLabel("E-posta adresi").fill(email);
        await page.getByLabel("Parola").fill(password);
        const authPost = page.waitForResponse(response => response.request().method() === "POST"
          && new URL(response.url()).pathname === "/api/auth/callback/credentials", { timeout: 15_000 });
        await page.getByRole("button", { name: "Giriş yap" }).click();
        expect((await authPost).status()).toBe(200);
        await expect(page).toHaveURL(/\/$/);
        const signedInCookies = await context.cookies();
        const ownerOnly = ["/staff", "/accounting/backups"];
        const managerRoutes = ["/sales/payment-terminal", "/smart-assistant", "/accounting", "/reports", "/cash/plan", "/insights", "/categories", "/customers",
          `/customers/${store}`, "/suppliers", `/suppliers/${store}`, "/purchases", "/purchases/orders",
          "/pos-devices/history", "/products/new", "/products/import", "/products/analysis", "/products/labels",
          "/products/counts", `/products/counts/${store}`, "/products/campaigns", "/products/pricing",
          `/products/${store}`, `/products/${store}/edit`, `/products/${store}/stock`,
          `/products/${store}/packages`, `/products/${store}/supplier-prices`];
        const sharedRoutes = ["/", "/intelligence", "/sales", "/sales/history", `/sales/history/${store}`, "/cash", "/products"];
        for (const path of [...ownerOnly, ...managerRoutes, ...sharedRoutes]) {
          const allowed = sharedRoutes.includes(path) || role === "OWNER" ||
            (role === "MANAGER" && managerRoutes.includes(path));
          if (process.env.DEBUG_WORKSPACE_MATRIX === "1") console.log(`WORKSPACE_ROUTE role=${role} path=${path} allowed=${allowed}`);
          const response = await page.goto(path, { waitUntil: "domcontentloaded", timeout: 60_000 });
          await expect(page).toHaveURL(new URL(allowed ? path : "/", baseURL).toString());
          expect(response?.ok(), path).toBe(true);
        }
        for (const path of ["/offline-setup", "/pos-devices", "/pos-offline"]) {
          if (process.env.DEBUG_WORKSPACE_MATRIX === "1") console.log(`WORKSPACE_OFFLINE_ROUTE role=${role} path=${path}`);
          await page.goto(path, { waitUntil: "domcontentloaded", timeout: 60_000 });
          await expect(page).toHaveURL(new URL("/sales", baseURL).toString());
        }
        await page.goto("/intelligence?budget=-500");
        const intelligenceNav = page.getByRole("navigation", { name: "Akıllı İşletme Merkezi bölümleri" });
        await expect(intelligenceNav.getByRole("link", { name: "Genel bakış", exact: true })).toHaveAttribute("aria-current", "page");
        if (role === "CASHIER") {
          await expect(intelligenceNav.getByRole("link", { name: "Akıllı analiz" })).toHaveCount(0);
          await page.goto("/intelligence?view=assistant&budget=-500");
          await expect(page.getByRole("region", { name: "İşletme genel bakışı" })).toBeVisible();
          await expect(page.locator("#inventory")).toHaveCount(0);
        } else {
          await intelligenceNav.getByRole("link", { name: "Akıllı analiz" }).click();
          await expect(page).toHaveURL(/view=assistant&budget=-500/);
          await expect(page.locator("#inventory")).toContainText("Geçersiz bütçe");
          await intelligenceNav.getByRole("link", { name: "Genel bakış", exact: true }).click();
          await expect(page).toHaveURL(new URL("/intelligence", baseURL).toString());
        }
        if (scope === "purchase") {
          await page.goto("/smart-assistant?lead=7&safety=5&budget=200&cashGuard=1&reserve=40&commitments=10#inventory");
          await expect(page.getByText("0,00 TL KDV dahil alış sınırı.", { exact: false })).toBeVisible();
          await expect(page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Dengeli · risk öncelikli" }) })
            .getByText("Bu sınırlar içinde aktarılabilir kalem yok.")).toBeVisible();
          await page.goto("/smart-assistant?liquidity=review&reserve=40#finance");
          await expect(page.getByText("Nakit konumu · TL", { exact: true })).toBeVisible();
          await expect(page.getByText("Başlangıç: 150,00 TL", { exact: true })).toBeVisible();
          if (process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.locator("#finance").screenshot({ path: testInfo.outputPath("assistant-finance.png"), style: "nextjs-portal { display: none; } header.sticky { position: static; }" });
          }
          await db.query('DELETE FROM "CashSession" WHERE id=$1 AND "storeId"=$1', [store]);
          await page.goto("/smart-assistant?lead=7&safety=5&budget=200#inventory");
          const balanced = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Dengeli · risk öncelikli" }) });
          await expect(balanced.getByText("1 kalem · 1 stok riski yüksek")).toBeVisible();
          await balanced.locator("summary").click();
          if (process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.getByRole("heading", { name: "Karşılaştırmalı satın alma planları" }).locator("xpath=ancestor::section[1]").screenshot({
              path: testInfo.outputPath("assistant-purchase.png"), style: "nextjs-portal { display: none; } header.sticky { position: static; }",
            });
          }
          await balanced.getByRole("link", { name: "Taslak önizlemesini aç" }).click();
          await expect(page.getByRole("combobox", { name: "Tedarikçi", exact: true })).toHaveValue(store);
          await expect(page.getByRole("combobox", { name: "Ürün 1", exact: true })).toHaveValue(store);
          await expect(page.getByText("Henüz hiçbir kayıt oluşturulmadı.", { exact: false })).toBeVisible();
          if (process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.getByRole("heading", { name: "Satın alma taslağını incele" }).locator("xpath=ancestor::form").screenshot({ path: testInfo.outputPath("assistant-draft.png"), style: "nextjs-portal { display: none; } header.sticky { position: static; }" });
          }
          const orders = await db.query('SELECT COUNT(*)::int AS count FROM "ProcurementOrder" WHERE "storeId"=$1', [store]);
          expect(orders.rows[0].count).toBe(0);
          await page.getByLabel("Sipariş numarası").fill("V3 planı");
          await page.getByRole("button", { name: "Taslak oluştur", exact: true }).click();
          await expect(page.getByText("Sipariş kaydedildi.")).toBeVisible();
          const outcome = await db.query(`SELECT o.status, i.quantity, COUNT(a.id)::int AS evidence
            FROM "ProcurementOrder" o JOIN "Inventory" i ON i."productId"=o."storeId" AND i."storeId"=o."storeId"
            LEFT JOIN "AuditEvent" a ON a."storeId"=o."storeId" AND a.action='SMART_ASSISTANT_DRAFT_CREATED'
            WHERE o."storeId"=$1 GROUP BY o.status,i.quantity`, [store]);
          expect(outcome.rows).toEqual([{ status: "DRAFT", quantity: "0.000", evidence: 1 }]);
          await page.goto("/smart-assistant?memory=review#recommendations");
          await expect(page.getByRole("link", { name: "V3 planı", exact: true })).toBeVisible();
          await page.goto("/smart-assistant?calendar=7#calendar");
          await expect(page.getByText("Belgeli tedarikçi ödemesi", { exact: true })).toBeVisible();
          await page.goto("/smart-assistant?catalog=1&lead=7&safety=5&budget=200&liquidity=review#stock-intelligence");
          const catalogGroup = page.locator("#stock-intelligence").getByRole("article").filter({ hasText: "Son 7 stoklu gözlem" });
          await expect(catalogGroup.getByRole("link", { name: store, exact: true })).toBeVisible();
          await expect(catalogGroup.getByRole("link", { name: foreign, exact: true })).toHaveCount(0);
          await expect(page.getByRole("heading", { name: "15 günlük görünüm" })).toBeVisible();
          await expect(page.locator("#finance").getByText("Belgeli ödeme: 100,00 TL")).toHaveCount(3);
          if (process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.locator("#stock-intelligence").screenshot({ path: testInfo.outputPath("assistant-stock.png"), style: "nextjs-portal { display: none; }" });
          }
          return;
        }
        if (scope === "assistant" && role !== "CASHIER") {
          await page.goto("/smart-assistant");
          await page.locator("#daily-summary > summary").click();
          await expect(page.getByRole("heading", { name: "Akıllı Asistan" })).toBeVisible();
          await expect(page.getByRole("heading", { name: "Günlük yönetici özeti" })).toBeVisible();
          if (role === "OWNER" && process.env.CAPTURE_ASSISTANT_UI === "1") {
            await expect(page.getByRole("heading", { name: "Günlük yönetici özeti" })).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath("assistant-desktop.png"), style: "nextjs-portal { display: none; }" });
          }
          const viewport = page.viewportSize()!;
          if (role === "OWNER" && process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.setViewportSize({ width: 1440, height: 900 });
            await page.screenshot({ path: testInfo.outputPath("assistant-editorial.png"), style: "nextjs-portal { display: none; }" });
          }
          await page.setViewportSize({ width: 390, height: 844 });
          await expect(page.getByRole("navigation", { name: "Asistan bölümleri" })).toBeVisible();
          if (role === "OWNER") {
            for (const width of [320, 375, 390, 768, 1024, 1440, 1920]) {
              await page.setViewportSize({ width, height: 844 });
              expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            }
            if (process.env.CAPTURE_ASSISTANT_UI === "1") {
              await page.evaluate(() => window.scrollTo(0, 0));
              await page.screenshot({ path: testInfo.outputPath("assistant-wide.png"), style: "nextjs-portal { display: none; }" });
            }
            await page.setViewportSize({ width: 390, height: 844 });
          }
          if (role === "OWNER" && process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.screenshot({ path: testInfo.outputPath("assistant-mobile.png"), style: "nextjs-portal { display: none; }" });
          }
          const themeToggle = page.getByRole("button", { name: "Açık ve koyu tema arasında geçiş yap" });
          await themeToggle.click();
          await expect(page.locator("html")).toHaveClass(/\bdark\b/);
          if (role === "OWNER" && process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.screenshot({ path: testInfo.outputPath("assistant-mobile-dark.png"), style: "nextjs-portal { display: none; }" });
            await page.setViewportSize({ width: 1440, height: 900 });
            await page.screenshot({ path: testInfo.outputPath("assistant-desktop-dark.png"), style: "nextjs-portal { display: none; }" });
            await page.setViewportSize({ width: 390, height: 844 });
          }
          await themeToggle.click();
          await page.getByText("Diğer analizler", { exact: true }).click();
          await page.getByRole("link", { name: "Fırsatlar", exact: true }).click();
          await expect(page).toHaveURL(/#opportunities$/);
          await expect(page.getByRole("heading", { name: "Fırsatlar ve kampanyalar" })).toBeInViewport();
          await page.setViewportSize(viewport);
          await page.getByRole("link", { name: "Birlikte satılan ürünleri incele" }).click();
          await expect(page.getByText("Örneklem yetersiz.", { exact: true })).toBeVisible();
          await revealPanel("parties");
          await page.getByRole("link", { name: "Gecikmiş müşteri alacaklarını incele" }).click();
          await expect(page.getByText("İncelenen hesaplarda doğrulanmış gecikme bulunmadı.")).toBeVisible();
          await page.getByRole("link", { name: "Tedarikçi vadelerini ve belgeli avansları incele" }).click();
          await expect(page.getByText("Geciken: 0,00 TL · Yaklaşan: 100,00 TL")).toBeVisible();
          await page.getByRole("link", { name: "Müşteri portföyünü incele" }).click();
          await expect(page.getByText("1,00 TL net · 1 fiş · ortalama 1,00 TL")).toBeVisible();
          await revealPanel("stock-intelligence");
          await page.getByRole("button", { name: "Talep tahminini hesapla" }).click();
          await expect(page.locator("#stock-intelligence").getByText("30 gün", { exact: true })).toBeVisible();
          await expect(page.getByText("Sermaye ABC için ürünün pozitif kayıtlı stok değeri gerekli.")).toBeVisible();
          await revealPanel("sales");
          await page.getByRole("link", { name: "Ödeme dağılımını ve dönem kıyasını incele" }).click();
          await expect(page.getByRole("heading", { name: "Günlük satış fişi yoğunluğu" })).toBeVisible();
          await revealPanel("finance");
          await page.getByRole("link", { name: "Birleşik nakit senaryolarını aç" }).click();
          await expect(page).toHaveURL(/forecast=cash/);
          await expect(page.locator("#finance")).toContainText("Bugünkü kasa ve banka tabanına");
          await expect(page.locator("#finance").getByText("Yetersiz geçmiş", { exact: true })).toHaveCount(3);
          await page.goto(`/smart-assistant?period=today&margin=profit&product=${store}&price=5&cost=10#profitability`);
          await expect(page.getByText("Brüt kâr: 0,61 TL", { exact: false })).toBeVisible();
          await revealPanel("inventory");
          await expect(page.getByRole("heading", { name: "Kritik stok ve sipariş planı" })).toBeVisible();
          await expect(page.locator("#inventory").getByRole("link", { name: store, exact: true })).toBeVisible();
          await expect(page.getByRole("main").getByRole("link", { name: foreign, exact: true })).toHaveCount(0);
          await page.getByText("Daha fazla soru", { exact: true }).click();
          await page.getByRole("button", { name: "Hangi ürünlerin stoğu bitiyor?" }).click();
          await page.getByRole("button", { name: "Sor", exact: true }).click();
          await expect(page.getByText("Kaynak: güncel stok kayıtları.", { exact: false })).toContainText(store);
          await page.getByRole("button", { name: "Bu ay kartlı satışlarım ne kadar?" }).click();
          await page.getByRole("button", { name: "Sor", exact: true }).click();
          await expect(page.getByText("Bu bir banka hesabı bakiyesi değildir.", { exact: false })).toBeVisible();
          await page.getByRole("button", { name: "20.000 TL bütçeyle hangi ürünleri almalıyım?" }).click();
          await page.getByRole("button", { name: "Sor", exact: true }).click();
          await expect(page.getByText("Bu değerler bilinmeden miktar hesaplamıyorum.", { exact: false })).toBeVisible();
          await page.getByRole("button", { name: "Peki 10.000 TL olursa?" }).click();
          await page.getByRole("button", { name: "Sor", exact: true }).click();
          await expect(page.getByText("Bu değerler bilinmeden miktar hesaplamıyorum.", { exact: false })).toHaveCount(2);
          if (role === "OWNER" && process.env.CAPTURE_ASSISTANT_UI === "1") {
            await page.locator("#chat").screenshot({ path: testInfo.outputPath("assistant-chat.png"), style: "nextjs-portal { display: none; } header.sticky { position: static; }" });
            await page.locator("#recommendations").screenshot({ path: testInfo.outputPath("assistant-tasks.png"), style: "nextjs-portal { display: none; }" });
          }
          await page.getByRole("button", { name: "Yeni sohbet" }).click();
          await expect(page.getByRole("log")).toBeEmpty();
          const stockWarning = page.getByRole("article").filter({ hasText: "Stoksuz ürünleri kontrol edin" });
          await expect(stockWarning).toBeVisible();
          if (role === "OWNER") {
            await stockWarning.getByRole("button", { name: "Okundu işaretle" }).click();
            await expect.poll(async () => (await db.query('SELECT status FROM "SmartRecommendationState" WHERE "storeId"=$1 AND "userId"=$2 AND fingerprint=$3', [store, email, "stock:empty"])).rows)
              .toEqual([{ status: "READ" }]);
            await expect(stockWarning).toHaveCount(0);
            await page.reload();
            await expect(stockWarning).toHaveCount(0);
            // Reset this test-only decision so snooze is independently exercised.
            await db.query('DELETE FROM "SmartRecommendationState" WHERE "storeId"=$1 AND "userId"=$2 AND fingerprint=$3', [store, email, "stock:empty"]);
            await page.reload();
            await expect(stockWarning).toBeVisible();
            await stockWarning.getByRole("combobox", { name: "Erteleme süresi" }).selectOption("1");
            await stockWarning.getByRole("button", { name: "Ertele", exact: true }).click();
            await expect(stockWarning).toHaveCount(0);
            expect((await db.query('SELECT status FROM "SmartRecommendationState" WHERE "storeId"=$1 AND "userId"=$2 AND fingerprint=$3', [store, email, "stock:empty"])).rows)
              .toEqual([{ status: "SNOOZED" }]);
            await page.reload();
            await expect(stockWarning).toHaveCount(0);
            await db.query('DELETE FROM "SmartRecommendationState" WHERE "storeId"=$1 AND "userId"=$2 AND fingerprint=$3', [store, email, "stock:empty"]);
            await page.reload();
            await stockWarning.getByRole("button", { name: "Takibe al", exact: true }).click();
            await expect(stockWarning.getByText("Takipte", { exact: true })).toBeVisible();
            expect((await db.query('SELECT status FROM "SmartRecommendationState" WHERE "storeId"=$1 AND "userId"=$2 AND fingerprint=$3', [store, email, "stock:empty"])).rows)
              .toEqual([{ status: "ACCEPTED" }]);
            await stockWarning.getByRole("textbox", { name: "Ret gerekçesi (isteğe bağlı)" }).fill("Stok kontrolü operatöre devredildi");
            await stockWarning.getByRole("button", { name: "Reddet", exact: true }).click();
            await expect(stockWarning).toHaveCount(0);
            expect((await db.query('SELECT status FROM "SmartRecommendationState" WHERE "storeId"=$1 AND "userId"=$2 AND fingerprint=$3', [store, email, "stock:empty"])).rows)
              .toEqual([{ status: "DISMISSED" }]);
            await page.getByText("Mağaza ayarları", { exact: true }).click();
            await page.getByLabel("Asistan etkin").uncheck();
            await page.getByRole("button", { name: "Ayarları kaydet" }).click();
            await expect(page.getByText("Bu mağazada Akıllı Asistan kapalı.")).toBeVisible();
            await page.getByLabel("Asistan etkin").check();
            await page.getByRole("button", { name: "Ayarları kaydet" }).click();
            await revealPanel("inventory");
            await expect(page.getByRole("heading", { name: "Kritik stok ve sipariş planı" })).toBeVisible();
          } else {
            await expect(page.getByText("Mağaza ayarları", { exact: true })).toHaveCount(0);
          }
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
        expect((await context.request.get("/api/barkodoku/search")).status()).toBe(400);
        expect((await context.request.get("/api/customers/search?q=xx")).status()).toBe(200);
        const ownCustomer = await context.request.get(`/api/customers/search?id=${store}`);
        expect(await ownCustomer.json()).toMatchObject({ customers: [{ id: store, balance: "0.00" }] });
        expect(await (await context.request.get(`/api/customers/search?id=${foreign}`)).json()).toEqual({ customers: [] });
        expect((await context.request.get("/api/purchases/products/search?q=xx")).status()).toBe(role === "CASHIER" ? 401 : 200);
        if (role !== "CASHIER") {
          expect(await (await context.request.get(`/api/purchases/products/search?q=${store}`)).json())
            .toMatchObject({ products: [{ id: store }] });
          expect(await (await context.request.get(`/api/purchases/products/search?q=${foreign}`)).json())
            .toEqual({ products: [] });
        }
        expect((await context.request.post("/api/sales/campaign-offer", { data: {} })).status()).toBe(400);
        const quote = await context.request.post("/api/sales/campaign-offer", {
          data: { items: [{ productId: store, quantity: "2" }], discount: "1" },
        });
        expect(quote.status()).toBe(200);
        expect(await quote.json()).toMatchObject({ subtotal: "25.00", discountTotal: "1.00", total: "24.00" });
        expect((await context.request.post("/api/sales/campaign-offer", {
          data: { items: [{ productId: foreign, quantity: "2" }], discount: "1" },
        })).status()).toBe(400);
        expect((await context.request.post("/api/offline/sales", { data: {} })).status()).toBe(400);
        if (role === "OWNER") {
          for (const [path, size] of [
            ["/api/sales/campaign-offer", 32_000], ["/api/offline/sales", 220_000],
            ["/api/offline/sealed-sales", 220_000], ["/api/offline/device-status", 10_000],
          ] as const) {
            expect((await context.request.post(path, { data: { padding: "a".repeat(size) } })).status(), path).toBe(413);
          }
        }
        expect((await context.request.get(`/reports/export?${range}`)).status()).toBe(role === "CASHIER" ? 401 : 200);
        for (const path of exports) {
          const response = await context.request.get(`${path}?${range}`, { maxRedirects: 0 });
          if (role === "CASHIER") {
            expect(response.status(), path).toBe(307);
          } else {
            expect(response.ok(), path).toBe(true);
          }
        }
        if (role === "OWNER") {
          await db.query('UPDATE "StockCount" SET title=$2 WHERE id=$1', [store, "  =1+1"]);
          const csv = await context.request.get(`/products/counts/${store}/export`);
          expect(csv.status()).toBe(200);
          const csvText = await csv.text();
          expect(csvText).toContain(`"'  =1+1"`);
          expect(csvText).not.toContain(foreign);
          await page.goto(`/products/counts/${store}`);
          await expect(page.getByRole("region", { name: "Stok sayımı kalemleri" })).not.toContainText(foreign);
        }
        expect((await context.request.get(`/customers/${foreign}/statement?${range}`, { maxRedirects: 0 })).status()).toBe(role === "CASHIER" ? 307 : 404);
        expect((await context.request.get(`/suppliers/${foreign}/statement?${range}`, { maxRedirects: 0 })).status()).toBe(role === "CASHIER" ? 307 : 404);
        if (role === "CASHIER") {
          expect((await search(store)).status()).toBe(403);
        } else {
          const own = await search(store);
          expect(own.ok()).toBe(true);
          expect(await own.json()).toMatchObject({ products: [{ id: store }] });
          expect(await (await search(foreign)).json()).toEqual({ products: [] });
        }
        const financialState = () => db.query(`
          SELECT
            (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM "Sale" s WHERE s."storeId" IN ($1,$2)) AS sales,
            (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM "JournalEntry" e WHERE e."storeId" IN ($1,$2)) AS journals,
            (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM "CashMovement" m WHERE m."storeId" IN ($1,$2)) AS cash,
            (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM "Inventory" i WHERE i."storeId" IN ($1,$2)) AS inventory,
            (SELECT jsonb_agg(c.balance ORDER BY c.id) FROM "Customer" c WHERE c."storeId" IN ($1,$2)) AS customers,
            (SELECT jsonb_agg(s.balance ORDER BY s.id) FROM "Supplier" s WHERE s."storeId" IN ($1,$2)) AS suppliers
        `, [store, foreign]).then(result => result.rows);
        const before = await financialState();
        const restoreCookies = async () => { await context.clearCookies(); await context.addCookies(signedInCookies); };
        if (role === "OWNER") {
          // A stale-session submission must start from a genuinely actionable form.
          await db.query('UPDATE "CashSession" SET "closedAt"=NOW() WHERE "storeId"=$1 AND "closedAt" IS NULL', [store]);
          await page.goto("/accounting");
          const button = page.getByRole("button", { name: "Açılış hazırlığını başlat" });
          const form = page.locator("form").filter({ has: button });
          await expect(button).toBeEnabled();
          await form.getByRole("checkbox").check();
          await db.query('UPDATE "User" SET "authVersion"="authVersion"+1 WHERE id=$1', [email]);
          const post = page.waitForRequest(request => request.method() === "POST" && new URL(request.url()).pathname === "/accounting", { timeout: 15_000 });
          await button.click();
          await post;
          await expect(page).toHaveURL(/\/login$/);
          expect((await db.query('SELECT "accountingStatus" FROM "Store" WHERE id=$1', [store])).rows)
            .toEqual([{ accountingStatus: "LEGACY" }]);
          await db.query('UPDATE "User" SET "authVersion"="authVersion"-1 WHERE id=$1', [email]);
          await restoreCookies();
        }
        for (const [label, change, restore] of [
          ["inactive", 'UPDATE "User" SET active=FALSE WHERE id=$1', 'UPDATE "User" SET active=TRUE WHERE id=$1'],
          ["moved", 'UPDATE "User" SET "storeId"=$2 WHERE id=$1', 'UPDATE "User" SET "storeId"=$2 WHERE id=$1'],
          ["revoked", 'UPDATE "User" SET "authVersion"="authVersion"+1 WHERE id=$1', 'UPDATE "User" SET "authVersion"="authVersion"-1 WHERE id=$1'],
        ] as const) {
          await db.query(change, label === "moved" ? [email, foreign] : [email]);
          await restoreCookies();
          await assertSessionDenied(label);
          await db.query(restore, label === "moved" ? [email, store] : [email]);
        }
        const cookie = signedInCookies.find(item => item.name.endsWith("next-auth.session-token"));
        expect(cookie).toBeDefined();
        const secret = process.env.AUTH_SECRET;
        if (!cookie || !secret) throw new Error("Missing isolated NextAuth session fixture");
        const expired = await encode({ secret, maxAge: -300, token: { id: email, storeId: store, role, authVersion: 0, invalidated: false } });
        for (const [label, value] of [["invalid", "invalid-session"], ["expired", expired]]) {
          await context.clearCookies();
          await context.addCookies([{ ...cookie, value }]);
          await assertSessionDenied(label);
        }
        expect(await financialState()).toEqual(before);
      } finally {
        await context.close();
      }
    }
    console.log("HTTP_DENIED_MATRIX " + JSON.stringify(Object.fromEntries(denied)));
  } finally {
    await db.end();
  }
});
}
}
