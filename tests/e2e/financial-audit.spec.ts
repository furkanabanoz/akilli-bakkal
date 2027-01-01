import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("financial audit opens from accounting, refreshes the findings and remains usable on mobile", async ({ page }) => {
  test.setTimeout(90_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID(), foreignStoreId = randomUUID(), ownerId = randomUUID(), cardId = randomUUID();
  const email = ownerId + "@audit.invalid", password = randomUUID() + "Aa1!";
  const customerName = "Denetim müşteri " + cardId.slice(0, 6);
  const foreignName = "Foreign audit secret " + randomUUID();
  const expenseId = randomUUID(), categoryId = randomUUID(), debitAccount = randomUUID(), creditAccount = randomUUID(), journalId = randomUUID();

  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt") VALUES ($1,$2,NOW()),($3,$4,NOW())',
      [storeId, "Financial audit E2E", foreignStoreId, "Foreign audit E2E"]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","emailVerified","updatedAt") VALUES ($1,$2,$3,$4,\'OWNER\',$5,TRUE,NOW())',
      [ownerId, "Audit owner", email, await hash(password, 10), storeId]);
    await db.query('INSERT INTO "Customer" (id,"storeId",name,balance,"updatedAt") VALUES ($1,$2,$3,120,NOW()),($4,$5,$6,450,NOW())',
      [cardId, storeId, customerName, randomUUID(), foreignStoreId, foreignName]);
    await db.query('INSERT INTO "CustomerLedgerEntry" (id,"storeId","customerId",type,amount,"balanceAfter") VALUES ($1,$2,$3,\'OPENING\',100,100)',
      [randomUUID(), storeId, cardId]);

    await db.query(`UPDATE "Store" SET "accountingStatus"='ACTIVE', "accountingActivatedAt"=NOW()-INTERVAL '1 day' WHERE id=$1`, [storeId]);
    await db.query('INSERT INTO "ExpenseCategory" (id,"storeId",name,"updatedAt") VALUES ($1,$2,$3,NOW())', [categoryId, storeId, "Audit expense"]);
    await db.query(`INSERT INTO "Expense" (id,"storeId","userId","categoryId",amount,"paymentChannel") VALUES ($1,$2,$3,$4,12,'BANK_TRANSFER')`, [expenseId, storeId, ownerId, categoryId]);

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/accounting");
    await page.getByRole("link", { name: "Finansal denetim merkezi" }).click();
    await expect(page).toHaveURL(/\/accounting\?audit=1$/);
    await expect(page.getByRole("heading", { name: "Finansal denetim merkezi" })).toBeVisible();
    await expect(page.getByRole("link", { name: customerName })).toHaveAttribute("href", "/customers/" + cardId);
    await expect(page.getByText("₺20,00", { exact: true })).toBeVisible();
    await expect(page.getByText(foreignName, { exact: true })).toHaveCount(0);
    await expect(page.getByText("Eksik kesinleşmiş fiş · Gider", { exact: true })).toBeVisible();
    await expect(page.getByText("İşlem kimliği: " + expenseId, { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // Isolated fixture simulates an independently corrected balance. A new
    // scan must read it; the audit did not perform the correction itself.
    expect((await db.query('SELECT balance::text AS balance FROM "Customer" WHERE id=$1', [cardId])).rows)
      .toEqual([{ balance: "120.00" }]);
    await db.query('UPDATE "Customer" SET balance=100 WHERE id=$1 AND "storeId"=$2', [cardId, storeId]);
    await db.query(`INSERT INTO "ChartOfAccount" (id,"storeId",code,name,type,"updatedAt") VALUES ($1,$3,'770','Gider','EXPENSE',NOW()),($2,$3,'102','Banka','ASSET',NOW())`, [debitAccount, creditAccount, storeId]);
    await db.query(`INSERT INTO "JournalEntry" (id,"storeId","entryNumber",description,"sourceType","sourceId",status,"idempotencyKey","updatedAt") VALUES ($1,$2,1,'Audit fixture','EXPENSE',$3,'POSTED',$4,NOW())`, [journalId, storeId, expenseId, "EXPENSE_REQUEST:" + randomUUID()]);
    await db.query('INSERT INTO "JournalLine" (id,"journalEntryId","accountId",debit,credit) VALUES ($1,$3,$4,11,0),($2,$3,$5,0,11)', [randomUUID(), randomUUID(), journalId, debitAccount, creditAccount]);
    await page.getByRole("button", { name: "Yeniden tara" }).click();
    await expect(page.getByText("Brüt tutar farkı · Gider", { exact: true })).toBeVisible();
    await expect(page.getByText("1 / 1 kapsam adayı kontrol edildi.", { exact: false })).toBeVisible();
    await expect(page.getByText("Bu kontrollerde tutarsızlık bulunmadı", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Eksik kesinleşmiş fiş · Gider", { exact: true })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await db.query('UPDATE "JournalLine" SET debit=CASE WHEN debit>0 THEN 12 ELSE 0 END, credit=CASE WHEN credit>0 THEN 12 ELSE 0 END WHERE "journalEntryId"=$1', [journalId]);
    await page.getByRole("button", { name: "Yeniden tara" }).click();
    await expect(page.getByText("Bu kontrollerde tutarsızlık bulunmadı", { exact: true })).toBeVisible();
    await expect(page.getByText("Brüt tutar farkı · Gider", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: customerName })).toHaveCount(0);
    await expect(page.getByText("Eksik kesinleşmiş fiş · Gider", { exact: true })).toHaveCount(0);
  } finally { await db.end(); }
});
