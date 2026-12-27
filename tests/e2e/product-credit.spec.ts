import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("product credit browser: archive guard, cash reversal, card settlement and linked financial records", async ({ page }) => {
  test.setTimeout(120000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID();
  const email = id + "@integration.invalid";
  const password = randomUUID() + "Aa1!";
  await db.connect();
  try {
    const identity = await db.query("SELECT current_database() AS name, inet_server_addr()::text AS host");
    expect(identity.rows[0].name).toMatch(/^akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);
    expect(identity.rows[0].host).toMatch(/^127\.0\.0\.1(?:\/32)?$/);

    // Seed only a synthetic outstanding product-credit debt; the isolated
    // PostgreSQL commerce suite separately exercises its originating sale.
    await db.query('INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt") VALUES ($1,$1,NOW(),\'ACTIVE\',NOW())', [id]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"emailVerified","storeId","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',TRUE,$1,NOW())', [id,email,await hash(password,10)]);
    await db.query('INSERT INTO "Customer" (id,"storeId",name,balance,"productCreditEnabled","productCreditAgreementReference","productCreditAgreedAt","updatedAt") VALUES ($1,$1,\'Browser Test Customer\',50,TRUE,$2,NOW(),NOW())', [id, 'BROWSER-' + id]);
    await db.query('INSERT INTO "Product" (id,"storeId",name,"salePrice","updatedAt") VALUES ($1,$1,\'Browser Test Product\',12.50,NOW())', [id]);
    await db.query('INSERT INTO "Sale" (id,"storeId","userId","customerId","paymentMethod",total,subtotal) VALUES ($1,$1,$1,$1,\'CREDIT\',50,50)', [id]);
    await db.query('INSERT INTO "SalePayment" (id,"storeId","saleId",method,amount) VALUES ($1,$1,$1,\'CREDIT\',50)', [id]);
    await db.query('INSERT INTO "SaleItem" (id,"saleId","productId","productName",quantity,"unitPrice","lineTotal") VALUES ($1,$1,$1,\'Browser Test Product\',4,12.50,50)', [id]);
    await db.query('INSERT INTO "ProductCreditLine" (id,"storeId","customerId","saleItemId","originalQuantity","remainingQuantity","originalAmount","remainingOriginalAmount") VALUES ($1,$1,$1,$1,4,4,50,50)', [id]);
    await db.query('INSERT INTO "CustomerLedgerEntry" (id,"storeId","customerId","saleId","userId",type,amount,"balanceAfter",method) VALUES ($1,$1,$1,$1,$1,\'CREDIT_SALE\',50,50,\'CREDIT\')', [id]);
    await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$1,$1,0)', [id]);
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
    const activationId = randomUUID();
    await db.query('INSERT INTO "Customer" (id,"storeId",name,"updatedAt") VALUES ($1,$2,\'Browser New Customer\',NOW())', [activationId,id]);
    await page.goto("/customers/" + activationId);
    const activationPanel = page.locator("details").filter({ has: page.getByText("Ürün veresiye hesabını etkinleştir", {exact:true}) });
    await activationPanel.getByText("Ürün veresiye hesabını etkinleştir", {exact:true}).click();
    await activationPanel.getByLabel("Anlaşma referansı").fill("BROWSER-ACTIVATION");
    await activationPanel.getByLabel("Müşteriyle belgelenmiş ürün veresiye anlaşması bulunduğunu onaylıyorum.").check();
    await activationPanel.getByRole("button", {name:"Ürün veresiye hesabını aç"}).click();
    await expect(page.getByText("Ürün veresiye hesabı etkinleştirildi. Fiyat farkı tahsilatı kapalıdır.", {exact:true})).toBeVisible();
    expect((await db.query('SELECT "productCreditEnabled", "productCreditAgreementReference", balance::text FROM "Customer" WHERE id=$1',[activationId])).rows).toEqual([{productCreditEnabled:true,productCreditAgreementReference:"BROWSER-ACTIVATION",balance:"0.00"}]);

    await page.goto("/customers/" + id);

    await page.getByRole("button", {name: "Müşteriyi arşivle"}).click();
    await expect(page.getByRole("alert").filter({ hasText: "Açık ürün veresiye borcu olan müşteri arşivlenemez." })).toBeVisible();
    await expect(page.getByRole("heading", {name: "Ürün-adet bazlı açık veresiye borcu"})).toBeVisible();

    // Cash collection and reversal must restore the original product debt before card settlement.
    const quotePanel = page.locator("details").filter({ has: page.getByText("Güncel fiyatlarla borcu hesapla", {exact:true}) });
    await quotePanel.getByText("Güncel fiyatlarla borcu hesapla", {exact:true}).click();
    await quotePanel.getByLabel("Browser Test Product ödeme miktarı").fill("1");
    await quotePanel.getByRole("button", {name:"Seçilenleri hesapla"}).click();
    await quotePanel.getByLabel("Ödeme yöntemi").selectOption("CASH");
    await quotePanel.getByRole("button", {name:"12.50 TL tahsil et", exact:true}).click();
    await expect.poll(async () => (await db.query('SELECT count(*)::int AS count FROM "ProductCreditSettlement" WHERE "storeId"=$1', [id])).rows[0].count).toBe(1);
    await page.goto("/customers/" + id);
    const reversalPanel = page.locator("details").filter({ has: page.getByText("Nakit ürün tahsilatı tersleme", {exact:true}) });
    await reversalPanel.getByText("Nakit ürün tahsilatı tersleme", {exact:true}).click();
    await reversalPanel.getByLabel("Tersleme açıklaması").fill("Browser cash refund");
    await reversalPanel.getByLabel("Nakit iadesi ve borcun yeniden açılmasını onaylıyorum.").check();
    await reversalPanel.getByRole("button", {name:"Tahsilatı tersle", exact:true}).click();
    await expect(page.getByText("Nakit ürün tahsilatı terslendi; cari borç ve ürün miktarı geri açıldı.")).toBeVisible();
    expect((await db.query('SELECT balance::text FROM "Customer" WHERE id=$1',[id])).rows).toEqual([{balance:"50.00"}]);
    expect((await db.query('SELECT "remainingQuantity"::text, "remainingOriginalAmount"::text FROM "ProductCreditLine" WHERE id=$1',[id])).rows).toEqual([{remainingQuantity:"4.000", remainingOriginalAmount:"50.00"}]);
    expect((await db.query(`SELECT e.amount::text, m.amount::text AS "cashAmount" FROM "CustomerLedgerEntry" e JOIN "CashMovement" m ON m."customerLedgerEntryId"=e.id WHERE e."storeId"=$1 AND e."productCreditReversalOfId" IS NOT NULL`,[id])).rows).toEqual([{amount:"12.50",cashAmount:"-12.50"}]);

    await quotePanel.getByText("Güncel fiyatlarla borcu hesapla", {exact:true}).click();
    await quotePanel.getByRole("button", {name:"Tüm borcu hesapla"}).click();
    await quotePanel.getByLabel("Ödeme yöntemi").selectOption("CARD");
    await quotePanel.getByRole("button", {name:"50.00 TL tahsil et", exact:true}).click();
    await expect.poll(async () => (await db.query(
      'SELECT count(*)::int AS count FROM "ProductCreditSettlement" WHERE "storeId"=$1', [id],
    )).rows[0].count).toBe(2);

    expect((await db.query('SELECT balance::text, active FROM "Customer" WHERE id=$1',[id])).rows).toEqual([{balance:"0.00", active:true}]);
    expect((await db.query('SELECT "remainingQuantity"::text, "remainingOriginalAmount"::text FROM "ProductCreditLine" WHERE id=$1',[id])).rows).toEqual([{remainingQuantity:"0.000", remainingOriginalAmount:"0.00"}]);
    const payment = await db.query(`SELECT e.id,e.amount::text,e.method::text, m.amount::text AS "cashAmount", m.method::text AS "cashMethod"
      FROM "CustomerLedgerEntry" e JOIN "ProductCreditSettlement" s ON s.id=e."productCreditSettlementId"
      JOIN "CashMovement" m ON m."customerLedgerEntryId"=e.id WHERE e."storeId"=$1 AND e.type='PAYMENT' AND e.method='CARD'`,[id]);
    expect(payment.rows).toHaveLength(1);
    expect(payment.rows[0]).toMatchObject({amount:"-50.00", method:"CARD",cashAmount:"50.00",cashMethod:"CARD"});
    expect((await db.query(`SELECT a.code,l.debit::text,l.credit::text FROM "JournalEntry" j
      JOIN "JournalLine" l ON l."journalEntryId"=j.id JOIN "ChartOfAccount" a ON a.id=l."accountId"
      WHERE j."storeId"=$1 AND j."sourceType"='CUSTOMER_PAYMENT' AND j."sourceId"=$2 AND j.status='POSTED'
      ORDER BY a.code`,[id,payment.rows[0].id])).rows).toEqual([
      {code:"108",debit:"50.00",credit:"0.00"},
      {code:"120",debit:"0.00",credit:"50.00"},
    ]);
    await page.goto("/customers/" + id);
    await expect(page.getByRole("heading", {name:"Ödenmemiş ürünler"})).toHaveCount(0);
    await page.getByRole("button", {name:"Müşteriyi arşivle"}).click();
    await expect(page.getByText("Müşteri arşivlendi; hesap geçmişi korundu.")).toBeVisible();
    expect((await db.query('SELECT active FROM "Customer" WHERE id=$1',[id])).rows).toEqual([{active:false}]);
  } finally {
    await db.end();
  }
});
