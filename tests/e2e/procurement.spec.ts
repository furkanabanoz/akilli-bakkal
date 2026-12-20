import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import axe from "axe-core";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("owner approves, receives partially, cancels remaining and returns invoiced stock", async ({ page }) => {
  test.setTimeout(120000);
  if (process.env.UI_AXE) await page.emulateMedia({ reducedMotion: "reduce" });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID(), email = id + "@integration.invalid", password = randomUUID() + "Aa1!";
  const inspectScreens = async (routes: string[]) => {
    const capture = process.env.UI_CAPTURE;
    const viewports = capture
      ? [[1920, 1080], [1366, 768], [1024, 768], [768, 1024], [390, 844]]
      : [360, 390, 768, 1024, 1280, 1440, 1920].map(width => [width, 900]);
    const desktopCapture = capture ? 1366 : 1440;
    for (const route of routes) {
        const response = await page.goto("/"+route);
        expect(response?.ok(), route).toBeTruthy();
        const retired = ["pos-devices","offline-setup","pos-offline"].includes(route);
        await expect(page).toHaveURL(url => url.pathname === (retired ? "/sales" : "/"+route));
        await expect(page.locator("main").first()).toBeVisible();
        await expect(page.getByText("İçerik yükleniyor…")).toHaveCount(0);
        await expect(page.getByText("Sayfa görüntülenemedi")).toHaveCount(0);
        if (process.env.UI_AXE) await page.addScriptTag({ content: axe.source });
        if (route === "") await expect(page.locator(".flex").first()).toHaveCSS("display", "flex");
        if (route === "") {
          await page.keyboard.press("Control+k");
          const search = page.getByPlaceholder("Sayfa veya işlem ara...");
          await expect(search).toBeFocused();
          await search.fill("ürün");
          await search.press("ArrowDown");
          await search.press("Escape");
          await expect(search).toBeHidden();
        }
        for (const [width, height] of viewports) {
          await page.setViewportSize({ width, height });
          for (const dark of [false,true]) {
            const overflow = await page.evaluate(async d => {
              const root = document.documentElement;
              root.setAttribute("data-theme-switching", "");
              localStorage.setItem("akilli-bakkal-theme", d ? "dark" : "light");
              root.classList.toggle("dark", d);
              await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
              root.removeAttribute("data-theme-switching");
              return document.documentElement.scrollWidth - innerWidth;
            },dark);
            expect.soft(overflow, route+" "+width+" "+dark).toBeLessThanOrEqual(0);
            if (process.env.UI_AXE && (width === 390 || width === desktopCapture)) {
              const violations = await page.evaluate(async () => {
                const engine = (window as unknown as Window & {axe: typeof axe}).axe;
                const result = await engine.run(document, {
                  runOnly: {type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]},
                  resultTypes:["violations"]
                });
                return result.violations.map(v=>({rule:v.id,nodes:v.nodes.map(n=>[n.target.join(" "),n.html.slice(0,160),n.failureSummary])}));
              });
              appendFileSync(test.info().outputPath("accessibility.jsonl"), JSON.stringify({route,width,dark,violations})+"\n");
              if (process.env.UI_AXE_STRICT) expect.soft(violations, `${route} ${width} dark=${dark}`).toEqual([]);
            }
            if (width === 390 || width === desktopCapture) {
              const phase = capture === "before" || capture === "after" ? `/${capture}` : "";
              await page.screenshot({path:"test-results/ui"+phase+"/"+(route.replaceAll("/","-")||"dashboard")+"-"+width+"-"+(dark?"dark":"light")+".png", animations:"disabled", caret:"initial"});
            }
          }
        }
      }
    };
  if (process.env.UI_MATRIX) {
    test.setTimeout(360000);
    await inspectScreens(["login","register","forgot-password","reset-password","verify-email","offline","urun-ara"]);
    await page.setViewportSize({width:1280,height:900});
  }
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt") VALUES ($1,$1,now(),\'ACTIVE\',now())', [id]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',$1,now())', [id,email,await hash(password,10)]);
    await db.query('INSERT INTO "Supplier" (id,name,"storeId","updatedAt") VALUES ($1,$1,$1,now())', [id]);
    await db.query('INSERT INTO "Product" (id,name,"storeId","salePrice","purchasePrice","updatedAt") VALUES ($1,\'TestMal\',$1,20,10,now())', [id]);
    await db.query('INSERT INTO "Inventory" (id,"productId","storeId","averageCost","inventoryValue","updatedAt") VALUES ($1,$1,$1,0,0,now())', [id]);
    for (const code of ["153","191","320","391"]) await db.query(
      'INSERT INTO "ChartOfAccount" (id,"storeId",code,name,type,"updatedAt") VALUES ($1,$2,$3,$3,$4,now())',
      [randomUUID(),id,code,code.startsWith("3") ? "LIABILITY" : "ASSET"]);
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/purchases/orders");
    await page.getByLabel("Sipariş numarası").fill("PO-1");
    await page.locator("select[name=supplierId]").selectOption(id);
    await page.locator("select[name=productId]").first().selectOption(id);
    await page.locator("input[name=quantity]").first().fill("5");
    await page.getByText("Taslak oluştur", { exact: true }).click();
    await page.getByText("Onayla", { exact: true }).click();
    await page.getByText("Teslim al ve fatura kaydet").click();
    await expect(page.getByLabel("TestMal miktarı")).toHaveValue("5");
    await page.getByLabel("TestMal miktarı").fill("3");
    await page.getByLabel("TestMal KDV oranı").fill("20");
    await page.getByLabel("Fatura numarası").fill("INV-1");
    await page.getByRole("button", { name: "Alış faturasını kaydet" }).click();
    await expect(page).toHaveURL(/created=/);
    await page.goto("/purchases/orders");
    await expect(page.getByRole("heading", { name: /PO-1.*Kısmen teslim alındı/ })).toBeVisible();
    await page.getByText("Teslim alınmamış kısmı iptal et").click();
    await expect(page.getByRole("heading", { name: /PO-1.*İptal edildi/ })).toBeVisible();
    await page.goto("/suppliers/" + id);
    await page.getByText(/İade et · Kalan/).click();
    await page.getByLabel("İade belge no").fill("RET-1");
    await page.getByLabel("Temel birim miktarı").fill("1");
    await page.locator("input[name=confirm]").check();
    await page.getByText("İadeyi kaydet", { exact: true }).click();
    await expect(page).toHaveURL(/returned=ok/);
    await expect(page.getByText(/İade et · Kalan 2/)).toBeVisible();
    expect((await db.query('SELECT balance::text FROM "Supplier" WHERE id=$1',[id])).rows[0].balance).toBe("24.00");
    await page.goto("/products/" + id + "/supplier-prices");
    await expect(page.getByRole("heading", { name: "Tedarikçi fiyatları" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "INV-1" })).toBeVisible();
    await page.goto("/products/labels?q=foo&q=bar");
    const labelsSearch = page.getByRole("searchbox").or(page.getByLabel("Ürün veya barkod"));
    await labelsSearch.fill("TestMal");
    await page.getByRole("button", { name: "Ara", exact: true }).click();
    await page.getByLabel("TestMal", { exact: true }).check();
    await page.getByLabel("Şablon").selectOption("thermal");
    await page.getByLabel("Termal genişlik (mm)").fill("80");
    await page.getByRole("button", { name: "Seçilen etiketleri hazırla" }).click();
    await expect(page.locator("article.retail-label")).toContainText("TestMal");
    await expect(page.locator("article.retail-label")).toHaveAttribute("style", /width:\s*80mm/);
    await page.goto("/products/import");
    const download = page.waitForEvent("download", { timeout: 15000 });
    await page.getByText("Excel şablonu").click();
    const file = await download;
    await page.getByLabel("Ürün dosyası").setInputFiles({
      name: file.suggestedFilename(), mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: await (await import("node:fs/promises")).readFile(await file.path()),
    });
    await page.getByText("Önizle", { exact: true }).click({ timeout: 15000 });
    await page.getByText("Tüm satırları onayla ve kaydet").click({ timeout: 15000 });
    await expect(page.getByText("1 başarılı, 0 başarısız")).toBeVisible();
    await page.goto("/products");
    const selectAll = page.getByTestId("products-select-all");
    await expect(async () => {
      if (!(await selectAll.isChecked())) await selectAll.press("Space");
      await expect(selectAll).toBeChecked({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(selectAll).toBeChecked();
    await expect(page.getByTestId("products-csv")).toBeVisible();
    await page.getByTestId("products-invert").click();
    await expect(selectAll).not.toBeChecked();
    await expect(page.getByTestId("products-csv")).toBeHidden();
    await page.getByRole("button", { name: /Aktifleri seç/ }).click();
    await expect(page.getByTestId("products-csv")).toBeVisible();
    await page.getByTestId("products-columns").click();
    await page.getByTestId("products-column-barcode").uncheck();
    await page.reload();
    await page.getByTestId("products-columns").click();
    await expect(page.getByTestId("products-column-barcode")).not.toBeChecked();
    await page.goto("/cash/plan");
    await page.getByLabel("Günlük satış hedefi").fill("500");
    await page.getByText("Hedefleri kaydet").click();
    await expect(page.getByText(/Plan kaydedildi/)).toBeVisible();
    await page.goto("/insights");
    await expect(page.getByRole("heading", { name: /İşletme analizi/ })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.goto("/products/new");
    const generate = page.getByRole("button", { name: "İşletme içi barkod üret" });
    await generate.focus();
    await generate.press("Enter");
    await expect(page.locator("#barcodes")).toHaveValue(/^20\d{11}$/);
    if (process.env.UI_MATRIX) {
      test.setTimeout(360000);
      // Detail fixtures are confined to the disposable acceptance database.
      await db.query('INSERT INTO "Customer" (id,"storeId",name,"updatedAt") VALUES ($1,$1,$2,now())',[id,"Örnek müşteri"]);
      await db.query('INSERT INTO "StockCount" (id,"storeId","createdById",title,"updatedAt") VALUES ($1,$1,$1,$2,now())',[id,"Örnek sayım"]);
      await db.query('INSERT INTO "Sale" (id,"storeId","userId","customerId","paymentMethod",total,subtotal) VALUES ($1,$1,$1,$1,$2,20,20)',[id,"CASH"]);
      await inspectScreens(["", "customers/"+id, "products/counts/"+id, "sales/history/"+id, "pos-devices/history", "pos-devices", "offline-setup", "pos-offline", "sales", "sales/history", "products", "products/analysis", "products/counts", "products/import", "products/new", "products/"+id, "products/"+id+"/edit", "products/pricing", "products/labels", "products/campaigns", "accounting/backups", "categories", "customers", "suppliers", "suppliers/"+id, "purchases", "purchases/orders", "accounting", "cash", "cash/plan", "reports", "insights", "staff", "products/"+id+"/packages", "products/"+id+"/stock", "products/"+id+"/supplier-prices"]);
    }
  } finally { await db.end(); }
});
