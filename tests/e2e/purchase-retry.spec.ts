import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("retries a direct purchase after the save response is lost without posting twice", async ({ page }) => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID();
  const email = id + "@integration.invalid";
  const password = randomUUID() + "Aa1!";
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt") VALUES ($1,$1,now(),\'ACTIVE\',now())', [id]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',$1,now())', [id, email, await hash(password, 10)]);
    await db.query('INSERT INTO "Supplier" (id,name,"storeId","updatedAt") VALUES ($1,$1,$1,now())', [id]);
    await db.query('INSERT INTO "Product" (id,name,"storeId","salePrice","purchasePrice","updatedAt") VALUES ($1,\'RetryMal\',$1,20,10,now())', [id]);
    await db.query('INSERT INTO "Inventory" (id,"productId","storeId","averageCost","inventoryValue","updatedAt") VALUES ($1,$1,$1,0,0,now())', [id]);
    await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$1,$1,100)', [id]);
    for (const code of ["100", "153", "191", "320"]) {
      await db.query('INSERT INTO "ChartOfAccount" (id,"storeId",code,name,type,"updatedAt") VALUES ($1,$2,$3,$3,$4,now())',
        [randomUUID(), id, code, code === "320" ? "LIABILITY" : "ASSET"]);
    }
    const signIn = async () => {
      await page.goto("/login");
      await page.getByLabel("E-posta adresi").fill(email);
      await page.getByLabel("Parola").fill(password);
      await page.getByRole("button", { name: "Giriş yap" }).click();
      await expect(page).toHaveURL(/\/$/);
    };
    await signIn();
    await page.goto("/purchases");

    const fillInvoice = async (invoiceNumber: string) => {
      await page.locator("select[name=supplierId]").selectOption(id);
      await page.getByLabel("Fatura numarası").fill(invoiceNumber);
      await page.getByRole("searchbox", { name: "Ürün adı veya barkod ile ara" }).fill("RetryMal");
      await page.getByRole("button", { name: /RetryMal/ }).click();
      await page.getByLabel("RetryMal miktarı").fill("3");
      await page.getByLabel("RetryMal KDV oranı").fill("20");
      await page.getByLabel("Peşin ödenen tutar").fill("9");
    };
    const submit = page.getByRole("button", { name: "Alış faturasını kaydet" });
    await fillInvoice("INV-1");
    const requestKey = await page.locator("input[name=idempotencyKey]").inputValue();
    const intercept = "**/purchases";
    const post = (forwardToServer: boolean) => page.route(intercept, async route => {
      if (route.request().method() !== "POST") return route.continue();
      if (forwardToServer) await route.fetch();
      await route.abort(forwardToServer ? "connectionreset" : "timedout");
    });

    await post(false);
    const beforeCommit = page.waitForEvent("requestfailed", request => request.method() === "POST");
    await submit.click();
    await beforeCommit;
    expect((await db.query(`SELECT
      (SELECT count(*)::int FROM "Purchase" WHERE "storeId"=$1) AS invoices,
      (SELECT quantity::int FROM "Inventory" WHERE "storeId"=$1) AS stock,
      (SELECT count(*)::int FROM "StockMovement" WHERE "storeId"=$1) AS stock_movements,
      (SELECT balance::text FROM "Supplier" WHERE "storeId"=$1) AS supplier,
      (SELECT count(*)::int FROM "SupplierLedgerEntry" WHERE "storeId"=$1) AS supplier_entries,
      (SELECT count(*)::int FROM "CashMovement" WHERE "storeId"=$1) AS cash_entries,
      (SELECT count(*)::int FROM "JournalEntry" WHERE "storeId"=$1) AS journals`, [id])).rows)
      .toEqual([{ invoices: 0, stock: 0, stock_movements: 0, supplier: "0.00", supplier_entries: 0, cash_entries: 0, journals: 0 }]);
    await page.unroute(intercept);
    await page.goto("/purchases");
    await expect(page.locator("input[name=idempotencyKey]")).toHaveValue(requestKey);
    await fillInvoice("INV-1");

    await post(true);
    const afterCommit = page.waitForEvent("requestfailed", request => request.method() === "POST");
    await submit.click();
    await afterCommit;
    await expect(async () => {
      expect((await db.query('SELECT count(*)::int AS n FROM "Purchase" WHERE "storeId"=$1', [id])).rows[0].n).toBe(1);
    }).toPass();
    await page.unroute(intercept);
    await page.context().clearCookies();
    await signIn();
    await page.goto("/purchases");
    await expect(page.getByText("Önceki gönderimin sonucu bilinmiyor.", { exact: false })).toBeVisible();
    await expect(page.locator("input[name=idempotencyKey]")).toHaveValue(requestKey);
    await fillInvoice("INV-1");
    await submit.click();
    await expect(page).toHaveURL(/created=/);
    expect((await db.query('SELECT id, "idempotencyKey" FROM "Purchase" WHERE "storeId"=$1', [id])).rows)
      .toEqual([{ id: new URL(page.url()).searchParams.get("created"), idempotencyKey: requestKey }]);
    expect((await db.query('SELECT quantity::int, "inventoryValue"::text FROM "Inventory" WHERE "storeId"=$1', [id])).rows)
      .toEqual([{ quantity: 3, inventoryValue: "30.00" }]);
    expect((await db.query('SELECT "quantityChange"::int FROM "StockMovement" WHERE "storeId"=$1', [id])).rows)
      .toEqual([{ quantityChange: 3 }]);
    expect((await db.query('SELECT balance::text FROM "Supplier" WHERE "storeId"=$1', [id])).rows)
      .toEqual([{ balance: "27.00" }]);
    expect((await db.query('SELECT type, amount::text FROM "SupplierLedgerEntry" WHERE "storeId"=$1 ORDER BY type::text', [id])).rows)
      .toEqual([{ type: "PAYMENT", amount: "-9.00" }, { type: "PURCHASE", amount: "36.00" }]);
    expect((await db.query('SELECT amount::text FROM "CashMovement" WHERE "storeId"=$1', [id])).rows)
      .toEqual([{ amount: "-9.00" }]);
    expect((await db.query('SELECT count(*)::int AS n, sum(debit-credit)::text AS difference FROM "JournalLine" WHERE "journalEntryId" IN (SELECT id FROM "JournalEntry" WHERE "storeId"=$1)', [id])).rows)
      .toEqual([{ n: 5, difference: "0.00" }]);

    // A fresh request is not an idempotent retry. The same invoice must
    // be rejected without creating any additional financial or stock entries.
    await page.goto("/purchases");
    await expect(page.getByText("Önceki gönderimin sonucu bilinmiyor.", { exact: false })).toHaveCount(0);
    await fillInvoice("INV-1");
    const duplicateKey = await page.locator("input[name=idempotencyKey]").inputValue();
    expect(duplicateKey).not.toBe(requestKey);
    await submit.dblclick();
    await expect(page).toHaveURL(/error=existingInvoice/);
    await expect(page.getByText("Yeni stok veya ödeme hareketi oluşturulmadı.", { exact: false })).toBeVisible();
    expect((await db.query(`SELECT
      (SELECT count(*)::int FROM "Purchase" WHERE "storeId"=$1) AS invoices,
      (SELECT quantity::int FROM "Inventory" WHERE "storeId"=$1) AS stock,
      (SELECT "inventoryValue"::text FROM "Inventory" WHERE "storeId"=$1) AS stock_value,
      (SELECT count(*)::int FROM "StockMovement" WHERE "storeId"=$1) AS stock_movements,
      (SELECT balance::text FROM "Supplier" WHERE "storeId"=$1) AS supplier,
      (SELECT count(*)::int FROM "SupplierLedgerEntry" WHERE "storeId"=$1) AS supplier_entries,
      (SELECT count(*)::int FROM "CashMovement" WHERE "storeId"=$1) AS cash_entries,
      (SELECT count(*)::int FROM "JournalEntry" WHERE "storeId"=$1) AS journals`, [id])).rows)
      .toEqual([{ invoices: 1, stock: 3, stock_value: "30.00", stock_movements: 1,
        supplier: "27.00", supplier_entries: 2, cash_entries: 1, journals: 2 }]);

    // After reviewing the history, a genuinely distinct invoice can be
    // recorded; a double click still produces only one additional purchase.
    await page.goto("/purchases");
    await expect(page.locator("input[name=idempotencyKey]")).toHaveValue(duplicateKey);
    await page.getByRole("button", { name: "Geçmişi kontrol ettim, yeni fatura başlat" }).click();
    await expect(page.locator("input[name=idempotencyKey]")).not.toHaveValue(duplicateKey);
    await fillInvoice("INV-2");
    await submit.dblclick();
    await expect(page).toHaveURL(/created=/);
    expect((await db.query(`SELECT count(*)::int AS invoices, count(DISTINCT "idempotencyKey")::int AS keys,
      count(DISTINCT "requestFingerprint")::int AS fingerprints FROM "Purchase" WHERE "storeId"=$1`, [id])).rows)
      .toEqual([{ invoices: 2, keys: 2, fingerprints: 2 }]);
    expect((await db.query(`SELECT
      (SELECT quantity::int FROM "Inventory" WHERE "storeId"=$1) AS stock,
      (SELECT "inventoryValue"::text FROM "Inventory" WHERE "storeId"=$1) AS stock_value,
      (SELECT sum("quantityChange")::int FROM "StockMovement" WHERE "storeId"=$1) AS stock_movements,
      (SELECT balance::text FROM "Supplier" WHERE "storeId"=$1) AS supplier,
      (SELECT sum(amount)::text FROM "SupplierLedgerEntry" WHERE "storeId"=$1) AS supplier_book,
      (SELECT sum(amount)::text FROM "CashMovement" WHERE "storeId"=$1) AS cash,
      (SELECT count(*)::int FROM "JournalEntry" WHERE "storeId"=$1) AS journals,
      (SELECT sum(debit-credit)::text FROM "JournalLine" JOIN "JournalEntry" ON "journalEntryId"="JournalEntry".id WHERE "storeId"=$1) AS difference`, [id])).rows)
      .toEqual([{ stock: 6, stock_value: "60.00", stock_movements: 6, supplier: "54.00",
        supplier_book: "54.00", cash: "-18.00", journals: 4, difference: "0.00" }]);
  } finally {
    await db.end();
  }
});
