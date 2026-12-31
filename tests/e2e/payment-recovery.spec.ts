import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { paymentStorageKey, type TillBoundPaymentScope, type PendingPayment } from "../../src/lib/payment-recovery";

test("full customer and supplier payments survive a lost committed response, till change and same-tab reload", async ({ page }) => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const userId = randomUUID();
  const customerId = randomUUID();
  const supplierId = randomUUID();
  let currentTill = randomUUID();
  const email = userId + "@integration.invalid";
  const password = randomUUID() + "Aa1!";
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt") VALUES ($1,$1,now(),\'ACTIVE\',now())', [storeId]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',$4,now())', [userId, email, await hash(password, 10), storeId]);
    await db.query('INSERT INTO "Customer" (id,name,"storeId",balance,"updatedAt") VALUES ($1,$1,$2,12.34,now())', [customerId, storeId]);
    await db.query('INSERT INTO "Supplier" (id,name,"storeId",balance,"updatedAt") VALUES ($1,$1,$2,56.78,now())', [supplierId, storeId]);
    await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$2,$3,100)', [currentTill, storeId, userId]);

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);

    for (const payment of [
      { operation: "CUSTOMER_PAYMENT" as const, targetId: customerId, path: `/customers/${customerId}`,
        accountTable: "Customer", ledgerTable: "CustomerLedgerEntry", amount: "12.34", submitLabel: "Tahsil et" },
      { operation: "SUPPLIER_PAYMENT" as const, targetId: supplierId, path: `/suppliers/${supplierId}`,
        accountTable: "Supplier", ledgerTable: "SupplierLedgerEntry", amount: "56.78", submitLabel: "Ödemeyi kaydet" },
    ]) {
      const scope: TillBoundPaymentScope = { storeId, userId, operation: payment.operation, targetId: payment.targetId, cashSessionId: currentTill };
      const key = paymentStorageKey(scope);
      const note = `Recovery ${payment.operation}`;
      const readPending = async (): Promise<PendingPayment | null> => page.evaluate(storageKey => {
        const raw = sessionStorage.getItem(storageKey);
        return raw ? JSON.parse(raw) : null;
      }, key);
      const snapshot = async () => (await db.query(`SELECT
        (SELECT balance::text FROM "${payment.accountTable}" WHERE id=$1) AS balance,
        (SELECT count(*)::int FROM "${payment.ledgerTable}" WHERE "storeId"=$2 AND type='PAYMENT') AS entries,
        (SELECT count(*)::int FROM "CashMovement" WHERE "storeId"=$2 AND type::text=$3) AS movements,
        (SELECT count(*)::int FROM "JournalEntry" WHERE "storeId"=$2 AND "sourceType"::text=$3) AS journals,
        (SELECT count(*)::int FROM "AuditEvent" WHERE "storeId"=$2 AND action=$3) AS audits        `, [payment.targetId, storeId, payment.operation])).rows[0];

      await page.goto(payment.path);
      const submit = page.getByRole("button", { name: payment.submitLabel, exact: true });
      const form = page.locator("form").filter({ has: submit });
      await expect(submit).toBeEnabled();
      await form.locator('input[name="amount"]').fill(payment.amount);
      await form.locator('select[name="method"]').selectOption("CASH");
      await form.locator('input[name="note"]').fill(note);

      const intercept = `**${payment.path}`;
      await page.route(intercept, async route => {
        if (route.request().method() !== "POST") return route.continue();
        await route.fetch(); // server has processed the real mutation
        await route.abort("connectionreset"); // browser never receives its receipt
      });
      const failed = page.waitForEvent("requestfailed", request =>
        request.method() === "POST" && new URL(request.url()).pathname === payment.path);
      await submit.click();
      await failed;
      await page.unroute(intercept);
      const pending = await readPending();
      expect(pending).toMatchObject({ version: 2, scope, amount: payment.amount, method: "CASH", note, documentId: "" });
      expect(pending?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
      const committed = await snapshot();
      expect(committed).toEqual({ balance: "0.00", entries: 1, movements: 1, journals: 1, audits: 1 });

      // Simulate closing the original till and opening another after the server
      // committed; recovery must confirm the existing receipt, never write to B.
      await db.query('UPDATE "CashSession" SET "closedAt"=now(), "closedByUserId"=$2 WHERE id=$1 AND "storeId"=$3', [currentTill, userId, storeId]);
      currentTill = randomUUID();
      await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$2,$3,100)', [currentTill, storeId, userId]);
      // Success-looking URL is intentionally not accepted as a receipt.
      const confirmation = page.getByText(payment.operation === "CUSTOMER_PAYMENT" ? "Tahsilat kaydedildi." : "Tedarikçi ödemesi kaydedildi.", { exact: true });
      await page.goto(payment.path + "?payment=1");
      await expect(confirmation).toHaveCount(0);
      await expect(page.getByText("Sonucu doğrulanmamış ödeme", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Aynı işlemi yeniden doğrula" })).toBeEnabled();
      expect(await readPending()).toEqual(pending);
      if (payment.operation === "CUSTOMER_PAYMENT") await expect(submit).toHaveCount(0);
      else await expect(submit).toBeDisabled();

      await page.getByRole("button", { name: "Aynı işlemi yeniden doğrula" }).click();
      await expect(page.getByText("Sonucu doğrulanmamış ödeme", { exact: true })).toHaveCount(0);
      await expect.poll(readPending).toBeNull();
      await expect(confirmation).toBeVisible();
      expect(await snapshot()).toEqual(committed);
      expect((await db.query('SELECT "cashSessionId" FROM "CashMovement" WHERE "storeId"=$1 AND type::text=$2', [storeId, payment.operation])).rows)
        .toEqual([{ cashSessionId: scope.cashSessionId }]);
      expect((await db.query(`SELECT "idempotencyKey", amount::text, note FROM "${payment.ledgerTable}" WHERE "storeId"=$1 AND type='PAYMENT'`, [storeId])).rows)
        .toEqual([{ idempotencyKey: pending!.idempotencyKey, amount: `-${payment.amount}`, note }]);
    }
    expect((await db.query('SELECT sum(debit-credit)::text AS difference FROM "JournalLine" JOIN "JournalEntry" ON "journalEntryId"="JournalEntry".id WHERE "storeId"=$1', [storeId])).rows)
      .toEqual([{ difference: "0.00" }]);
  } finally {
    await db.end();
  }
});
