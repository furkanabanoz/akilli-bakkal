import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("cash expenses and adjustments survive a lost committed response", async ({ page }) => {
  test.setTimeout(120_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const userId = randomUUID();
  const categoryId = randomUUID();
  const sessionId = randomUUID();
  const email = userId + "@integration.invalid";
  const password = randomUUID() + "Aa1!";
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt") VALUES ($1,$1,now(),\'ACTIVE\',now())', [storeId]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',$4,now())', [userId,email,await hash(password,10),storeId]);
    await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$2,$3,100)', [sessionId,storeId,userId]);
    await db.query('INSERT INTO "ExpenseCategory" (id,name,"storeId","updatedAt") VALUES ($1,$1,$2,now())', [categoryId,storeId]);

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);

    for (const command of [
      { kind: "expense", label: "Gideri kaydet", source: "EXPENSE", movement: "EXPENSE", cashAmount: "-7.12", keyPrefix: "EXPENSE_REQUEST:" },
      { kind: "movement", label: "Hareketi kaydet", source: "MANUAL", movement: "MANUAL_IN", cashAmount: "7.12", keyPrefix: "CASH_ADJUSTMENT_REQUEST:" },
    ]) {
      await page.goto("/cash");
      const submit = page.getByRole("button", { name: command.label, exact: true });
      const form = page.locator("form").filter({ has: submit });
      await expect(submit).toBeEnabled();
      await form.locator('[name="amount"]').fill("7.12");
      await form.locator('[name="note"]').fill("Kesinti kontrolü");
      if (command.kind === "expense") {
        await form.locator('[name="categoryId"]').selectOption(categoryId);
        await form.locator('[name="method"]').selectOption("CASH");
      } else {
        await form.locator('[name="operation"]').selectOption("BANK_IN");
      }
      await page.route("**/cash", async route => {
        if (route.request().method() !== "POST") return route.continue();
        await route.fetch();
        await route.abort("connectionreset");
      });
      const lost = page.waitForEvent("requestfailed", req => req.method() === "POST" && new URL(req.url()).pathname === "/cash");
      await submit.click();
      await lost;
      await page.unroute("**/cash");

      const key = "akilli-bakkal:cash-command:v1:" + JSON.stringify([storeId, userId, command.kind]);
      const pending = await page.evaluate(k => JSON.parse(sessionStorage.getItem(k) ?? "null"), key);
      expect(pending.key).toMatch(/^[a-f0-9-]{36}$/);
      const verifyPosting = async () => {
        const movements = await db.query('SELECT amount::text,"cashSessionId" FROM "CashMovement" WHERE "storeId"=$1 AND type::text=$2', [storeId,command.movement]);
        expect(movements.rows).toEqual([{ amount: command.cashAmount, cashSessionId: sessionId }]);
        const journals = await db.query('SELECT "idempotencyKey",sum(l.debit)::text AS debit,sum(l.credit)::text AS credit FROM "JournalEntry" j JOIN "JournalLine" l ON j.id=l."journalEntryId" WHERE j."storeId"=$1 AND j."sourceType"::text=$2 GROUP BY j.id', [storeId,command.source]);
        expect(journals.rows).toEqual([{ idempotencyKey: command.keyPrefix + pending.key, debit: "7.12", credit: "7.12" }]);
        const expenses = await db.query('SELECT amount::text FROM "Expense" WHERE "storeId"=$1', [storeId]);
        expect(expenses.rows).toEqual([{ amount: "7.12" }]);
      };
      await verifyPosting();
      if (command.kind === "movement") {
        // The next cashier has opened a new session before the original operator reloads.
        await db.query('UPDATE "CashSession" SET "closedAt"=now(), "closedByUserId"=$2 WHERE id=$1', [sessionId,userId]);
        await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$2,$3,100)', [randomUUID(),storeId,userId]);
      }
      await page.goto("/cash?" + command.kind + "=created");
      await expect(page.getByText("Kasa kaydı başarıyla güncellendi.", { exact: true })).toHaveCount(0);
      const retry = page.getByRole("button", { name: "Aynı işlemi yeniden doğrula", exact: true });
      await expect(retry).toBeEnabled();
      await retry.click();
      await expect.poll(() => page.evaluate(k => sessionStorage.getItem(k), key)).toBeNull();
      await expect(page.getByText(command.kind === "expense" ? "Gider kaydedildi." : "Nakit hareketi kaydedildi.", { exact: true })).toBeVisible();
      await verifyPosting();
    }
    // The original request never reaches the server, and its till closes before retry.
    await page.goto("/cash");
    const submit = page.getByRole("button", { name: "Hareketi kaydet", exact: true });
    const form = page.locator("form").filter({ has: submit });
    await expect(submit).toBeEnabled();
    await form.locator('[name="amount"]').fill("3.00");
    await form.locator('[name="note"]').fill("Eski kasa isteği");
    await form.locator('[name="operation"]').selectOption("BANK_IN");
    await page.route("**/cash", route => route.request().method() === "POST" ? route.abort("connectionreset") : route.continue());
    const lost = page.waitForEvent("requestfailed", req => req.method() === "POST" && new URL(req.url()).pathname === "/cash");
    await submit.click();
    await lost;
    await page.unroute("**/cash");

    await db.query('UPDATE "CashSession" SET "closedAt"=now(), "closedByUserId"=$2 WHERE "storeId"=$1 AND "closedAt" IS NULL', [storeId,userId]);
    await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$2,$3,100)', [randomUUID(),storeId,userId]);
    await page.goto("/cash");
    const retry = page.getByRole("button", { name: "Aynı işlemi yeniden doğrula", exact: true });
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(page.getByText("Önceki kasa oturumu kapalı ve işlem kaydedilmedi.", { exact: false })).toBeVisible();
    await expect(submit).toBeEnabled();
    expect((await db.query('SELECT count(*)::int AS count FROM "CashMovement" WHERE "storeId"=$1', [storeId])).rows[0].count).toBe(2);
  } finally {
    await db.end();
  }
});
