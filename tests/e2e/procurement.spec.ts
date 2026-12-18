import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("owner approves, receives partially, cancels remaining and returns invoiced stock", async ({ page }) => {
  test.setTimeout(120000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID(), email = id + "@integration.invalid", password = randomUUID() + "Aa1!";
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
    await expect(page.getByText(/PO-1.*Kısmi teslim/)).toBeVisible();
    await page.getByText("Teslim alınmamış kısmı iptal et").click();
    await expect(page.getByText(/PO-1.*İptal/)).toBeVisible();
    await page.goto("/suppliers/" + id);
    await page.getByText(/İade et · Kalan/).click();
    await page.getByLabel("İade belge no").fill("RET-1");
    await page.getByLabel("Temel birim miktarı").fill("1");
    await page.locator("input[name=confirm]").check();
    await page.getByText("İadeyi kaydet", { exact: true }).click();
    await expect(page).toHaveURL(/returned=ok/);
    await expect(page.getByText(/İade et · Kalan 2/)).toBeVisible();
    expect((await db.query('SELECT balance::text FROM "Supplier" WHERE id=$1',[id])).rows[0].balance).toBe("24.00");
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
  } finally { await db.end(); }
});
