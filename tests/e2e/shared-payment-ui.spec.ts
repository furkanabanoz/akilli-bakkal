import { expect, test, type Page, type Route } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { Client } from "pg";
import { paymentStorageKey, type TillBoundPaymentScope, type PendingPayment } from "../../src/lib/payment-recovery";

test("two customer account tabs recover one shared committed payment without creating a second financial write", async ({ page, context }) => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const scope: TillBoundPaymentScope = {
    storeId: randomUUID(), userId: randomUUID(), targetId: randomUUID(),
    operation: "CUSTOMER_PAYMENT", cashSessionId: randomUUID(),
  };
  const { storeId, userId, targetId, cashSessionId } = scope;
  const email = userId + "@integration.invalid";
  const password = randomUUID() + "Aa1!";
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt") VALUES ($1,$1,now(),\'ACTIVE\',now())', [storeId]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',$4,now())', [userId, email, await hash(password, 10), storeId]);
    await db.query('INSERT INTO "Customer" (id,name,"storeId",balance,"updatedAt") VALUES ($1,$1,$2,100.00,now())', [targetId, storeId]);
    await db.query('INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount") VALUES ($1,$2,$3,100)', [cashSessionId, storeId, userId]);
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
    const other = await context.newPage();
    const path = `/customers/${targetId}`;
    const intercept = `**${path}`;
    const snapshot = async () => (await db.query(`SELECT
      (SELECT balance::text FROM "Customer" WHERE id=$1) AS balance,
      (SELECT count(*)::int FROM "CustomerLedgerEntry" WHERE "storeId"=$2 AND type='PAYMENT') AS entries,
      (SELECT count(*)::int FROM "CashMovement" WHERE "storeId"=$2 AND type='CUSTOMER_PAYMENT') AS movements,
      (SELECT count(*)::int FROM "JournalEntry" WHERE "storeId"=$2 AND "sourceType"='CUSTOMER_PAYMENT') AS journals,
      (SELECT count(*)::int FROM "AuditEvent" WHERE "storeId"=$2 AND action='CUSTOMER_PAYMENT') AS audits`, [targetId, storeId])).rows[0];
    const pending = (tab: Page) => tab.getByText("Sonucu doğrulanmamış ödeme", { exact: true });
    const submit = (tab: Page) => tab.getByRole("button", { name: "Tahsil et", exact: true });
    const paymentForm = (tab: Page) => tab.locator("form").filter({ has: submit(tab) });
    await Promise.all([page.goto(path), other.goto(path)]);
    for (const tab of [page, other]) {
      await expect(submit(tab)).toBeEnabled();
      await paymentForm(tab).locator('input[name="amount"]').fill("10.00");
      await paymentForm(tab).locator('select[name="method"]').selectOption("CASH");
      await paymentForm(tab).locator('input[name="note"]').fill("Shared first");
    }
    let sent = 0, aborted = 0;
    const loseResponse = async (route: Route) => {
      if (route.request().method() !== "POST") return route.continue();
      sent++;
      await route.fetch();
      await route.abort("connectionreset");
      aborted++;
    };
    await Promise.all([page.route(intercept, loseResponse), other.route(intercept, loseResponse)]);
    // Simultaneously submit two already-prepared forms. A losing page may see
    // the broadcast before its event dispatches; either way its new UUID may
    // not leave the browser.
    await Promise.all([page, other].map(tab => paymentForm(tab).evaluate(form => (form as HTMLFormElement).requestSubmit())));
    await expect.poll(() => aborted).toBe(1);
    expect(sent).toBe(1);
    await expect(pending(page)).toBeVisible();
    await expect(pending(other)).toBeVisible();
    expect(await snapshot()).toEqual({ balance: "90.00", entries: 1, movements: 1, journals: 1, audits: 1 });
    const key = paymentStorageKey(scope);
    const readShadow = (tab: Page) => tab.evaluate(k => sessionStorage.getItem(k), key);
    const [shadowA, shadowB] = await Promise.all([readShadow(page), readShadow(other)]);
    expect(Number(shadowA !== null) + Number(shadowB !== null)).toBe(1);
    const staleTab = shadowA !== null ? page : other;
    const recoveryTab = shadowA !== null ? other : page;
    const raw = shadowA ?? shadowB;
    expect(raw).not.toBeNull();
    const original: PendingPayment = JSON.parse(raw!);
    expect(original.scope).toEqual(scope);
    await Promise.all([page.unroute(intercept), other.unroute(intercept)]);
    // Use the other tab to verify the already-committed receipt.
    await recoveryTab.getByRole("button", { name: "Aynı işlemi yeniden doğrula" }).click();
    await expect(pending(recoveryTab)).toHaveCount(0);
    await expect(recoveryTab.getByText("Tahsilat kaydedildi.", { exact: true })).toBeVisible();
    expect(await snapshot()).toEqual({ balance: "90.00", entries: 1, movements: 1, journals: 1, audits: 1 });
    // Simulate a stale old shadow left in a suspended tab, then start a new
    // command from the other tab and deliberately drop it before any write.
    await staleTab.evaluate(({ k, value }) => sessionStorage.setItem(k, value), { k: key, value: raw! });
    await expect(submit(recoveryTab)).toBeEnabled();
    await paymentForm(recoveryTab).locator('input[name="amount"]').fill("6.00");
    await paymentForm(recoveryTab).locator('select[name="method"]').selectOption("CASH");
    await paymentForm(recoveryTab).locator('input[name="note"]').fill("Shared second");
    await recoveryTab.route(intercept, route => route.request().method() === "POST" ? route.abort("connectionreset") : route.continue());
    const dropped = recoveryTab.waitForEvent("requestfailed", request => request.method() === "POST" && new URL(request.url()).pathname === path);
    await submit(recoveryTab).click();
    await dropped;
    await expect(recoveryTab.getByText("Açıklama: Shared second", { exact: true })).toBeVisible();
    await recoveryTab.unroute(intercept);
    expect((await snapshot()).entries).toBe(1);
    await staleTab.reload();
    await expect(staleTab.getByText("Açıklama: Shared second", { exact: true })).toBeVisible();
    expect(await readShadow(staleTab)).toBeNull();
    await staleTab.getByRole("button", { name: "Aynı işlemi yeniden doğrula" }).click();
    await expect(pending(staleTab)).toHaveCount(0);
    expect(await snapshot()).toEqual({ balance: "84.00", entries: 2, movements: 2, journals: 2, audits: 2 });
    const rows = (await db.query('SELECT "idempotencyKey", amount::text FROM "CustomerLedgerEntry" WHERE "storeId"=$1 AND type=\'PAYMENT\' ORDER BY "createdAt"', [storeId])).rows;
    expect(rows[0]).toEqual({ idempotencyKey: original.idempotencyKey, amount: "-10.00" });
    expect(rows[1].idempotencyKey).not.toBe(original.idempotencyKey);
    expect(rows[1].amount).toBe("-6.00");
  } finally {
    await db.end();
  }
});
