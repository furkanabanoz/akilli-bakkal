import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { submitMutatedForm } from "./helpers/submit-mutated-form";

test("customer archive filters, statement history, restore and store isolation", async ({ page }) => {
  test.setTimeout(90_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID(), foreignStoreId = randomUUID();
  const ownerId = randomUUID(), managerId = randomUUID(), cashierId = randomUUID();
  const customerId = randomUUID(), foreignId = randomUUID(), ledgerId = randomUUID();
  const password = `${randomUUID()}Aa1!`;
  const email = (id: string) => `${id}@archive.integration.invalid`;
  const targetName = "Archive Target Customer";
  const foreignName = "Foreign Archive Secret";
  const rows = () => page.locator("main table tbody tr");
  const restore = () => page.locator('section[aria-label="Arşivlenen müşteri"] form');
  const login = async (id: string) => {
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email(id));
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
  };
  const status = (name: RegExp) => page.getByRole("navigation", { name: "Müşteri durumu" }).getByRole("link", { name });
  const account = async () => ({
    customer: (await db.query('SELECT active, balance::text, "creditLimit"::text, "creditPolicy", "paymentTermDays" FROM "Customer" WHERE id=$1', [customerId])).rows[0],
    ledger: (await db.query('SELECT id, type, amount::text, "balanceAfter"::text, note FROM "CustomerLedgerEntry" WHERE "storeId"=$1 AND "customerId"=$2 ORDER BY id', [storeId, customerId])).rows,
  });
  const posCustomers = async () => {
    const response = await page.request.get(`/api/customers/search?id=${customerId}`);
    expect(response.ok()).toBe(true);
    return (await response.json()).customers;
  };

  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"updatedAt") VALUES ($1,$2,NOW()), ($3,$4,NOW())', [storeId,"Archive test store",foreignStoreId,"Foreign archive store"]);
    const digest = await hash(password, 10);
    for (const [id, role] of [[ownerId,"OWNER"],[managerId,"MANAGER"],[cashierId,"CASHIER"]]) {
      await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"emailVerified","storeId","updatedAt") VALUES ($1,$2,$3,$4,$5,TRUE,$6,NOW())', [id,role,email(id),digest,role,storeId]);
    }
    await db.query('INSERT INTO "Customer" (id,"storeId",name,active,balance,"creditLimit","creditPolicy","paymentTermDays","updatedAt") VALUES ($1,$2,$3,TRUE,42.50,100.00,\'BLOCK\',30,NOW()), ($4,$5,$6,FALSE,9.99,NULL,\'BLOCK\',NULL,NOW())', [customerId,storeId,targetName,foreignId,foreignStoreId,foreignName]);
    await db.query('INSERT INTO "CustomerLedgerEntry" (id,"storeId","customerId","userId",type,amount,"balanceAfter",note) VALUES ($1,$2,$3,$4,\'OPENING\',42.50,42.50,$5)', [ledgerId,storeId,customerId,ownerId,"Archive ledger evidence"]);
    for (let i=0; i<26; i++) {
      await db.query('INSERT INTO "Customer" (id,"storeId",name,active,"updatedAt") VALUES ($1,$2,$3,FALSE,NOW())', [randomUUID(),storeId,`Archive Bulk ${i.toString().padStart(2,"0")}`]);
    }
    const before = await account();

    await login(ownerId);
    await page.goto("/customers");
    await expect(status(/Aktif müşteriler/)).toHaveAttribute("aria-current","page");
    await expect(status(/Arşivlenen müşteriler/)).toContainText("26");
    await expect(rows()).toHaveCount(1);
    await expect(rows()).toContainText(targetName);
    expect(await posCustomers()).toHaveLength(1);

    await page.getByRole("link", { name: targetName, exact: true }).click();
    await page.getByRole("button", { name: "Müşteriyi arşivle", exact: true }).click();
    await expect(page).toHaveURL(/\?archived=1$/);
    await expect(page.getByText("Müşteri arşivlendi; hesap geçmişi korundu.", { exact: true })).toBeVisible();
    await expect(page.getByText("Archive ledger evidence", { exact: true })).toBeVisible();
    expect(await account()).toEqual({ ...before, customer: { ...before.customer, active: false } });
    expect(await posCustomers()).toHaveLength(0);

    await page.getByRole("link", { name: /Arşivlenen müşteriler/ }).click();
    await expect(page).toHaveURL(/\?tab=archived$/);
    await expect(status(/Arşivlenen müşteriler/)).toHaveAttribute("aria-current","page");
    await expect(status(/Arşivlenen müşteriler/)).toContainText("27");
    await expect(rows()).toHaveCount(25);
    await expect(page.getByText(foreignName, { exact: true })).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Müşteri ara" }).fill("Archive");
    await page.getByRole("search").getByRole("button", { name: "Ara" }).click();
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual({tab:"archived",q:"Archive"});
    await page.getByRole("link", { name: "Sonraki" }).click();
    await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual({tab:"archived",q:"Archive",page:"2"});
    await expect(rows()).toHaveCount(2);
    await expect(rows().filter({hasText: targetName})).toHaveCount(1);
    await page.getByRole("link", { name: "Temizle" }).click();
    await expect(page).toHaveURL(/\?tab=archived$/);
    await status(/Aktif müşteriler/).click();
    await expect(rows()).toHaveCount(0);
    await status(/Tüm müşteriler/).click();
    await expect(status(/Tüm müşteriler/)).toHaveAttribute("aria-current","page");
    await expect(status(/Tüm müşteriler/)).toContainText("27");
    await page.goto("/customers?tab=archived&q=Target");
    await expect(rows()).toHaveCount(1);
    await expect(rows()).toContainText(targetName);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(page.getByRole("button", { name: `Aktif yap: ${targetName}` })).toBeVisible();
    await page.getByRole("link", { name: `Ekstre: ${targetName}` }).click();

    await submitMutatedForm(restore(), { customerId: foreignId });
    await expect.poll(() => new URL(page.url()).searchParams.get("error")).toBe("notfound");
    expect((await db.query('SELECT active FROM "Customer" WHERE id=$1',[foreignId])).rows[0]).toEqual({active:false});
    expect((await account()).customer.active).toBe(false);

    await login(managerId);
    await page.goto(`/customers/${customerId}`);
    await expect(page.getByText("Archive ledger evidence", { exact: true })).toBeVisible();
    await restore().getByRole("button", { name: "Müşteriyi yeniden aktifleştir" }).click();
    await expect(page).toHaveURL(/\?restored=1$/);
    await expect(page.getByText("Müşteri yeniden aktifleştirildi; hesap geçmişi korundu.", { exact: true })).toBeVisible();
    expect(await account()).toEqual(before);
    expect(await posCustomers()).toHaveLength(1);
    await page.goto("/customers?tab=archived&q=Target");
    await expect(rows()).toHaveCount(0);
    await status(/Aktif müşteriler/).click();
    await expect(rows()).toHaveCount(1);
    await expect(rows()).toContainText(targetName);
    const quick = (await db.query('SELECT id, name FROM "Customer" WHERE "storeId"=$1 AND NOT active ORDER BY name LIMIT 1', [storeId])).rows[0];
    await page.goto("/customers?tab=archived&q=" + encodeURIComponent(quick.name));
    await page.getByRole("button", { name: `Aktif yap: ${quick.name}`, exact: true }).click();
    await expect(page).toHaveURL(/\?restored=1$/);
    expect((await db.query('SELECT active FROM "Customer" WHERE id=$1', [quick.id])).rows[0].active).toBe(true);
    await login(cashierId);
    await page.goto("/customers?tab=archived");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText(foreignName,{exact:true})).toHaveCount(0);
  } finally { await db.end(); }
});
