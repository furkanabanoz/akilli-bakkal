import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("insights shows VAT-exclusive financial totals and guards unknown costs", async ({ page }) => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID(), sale = randomUUID(), email = `${id}@integration.invalid`, password = `${randomUUID()}Aa1!`;
  await db.connect();
  try {
    expect((await db.query("SELECT current_database() AS name")).rows[0].name).toMatch(/^akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);
    await db.query(`INSERT INTO "Store" (id,name,"updatedAt","accountingStatus") VALUES ($1,$1,now(),'LEGACY')`, [id]);
    await db.query(`INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt",active,"emailVerified") VALUES ($1,$1,$2,$3,'OWNER',$1,now(),true,true)`, [id,email,await hash(password,10)]);
    await db.query(`INSERT INTO "Product" (id,name,"storeId","salePrice","purchasePrice","minStock","vatRate","updatedAt") VALUES ($1,'Insights fixture',$1,120,60,0,20,now())`, [id]);
    await db.query(`INSERT INTO "Sale" (id,"storeId","userId","paymentMethod",total,subtotal,"createdAt") VALUES ($1,$2,$2,'CASH',120,120,now())`, [sale,id]);
    await db.query(`INSERT INTO "SaleItem" (id,"saleId","productId","productName",quantity,"unitPrice","lineTotal","vatRate","costAmount") VALUES ($1,$1,$2,'Insights fixture',1,120,120,20,60)`, [sale,id]);
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    // Istanbul midnight is 21:00 UTC on the preceding calendar day.
    const boundarySales = [
      ["2026-12-09T20:59:59Z", 120],
      ["2026-12-09T21:00:00Z", 120],
      ["2026-12-10T20:59:59Z", 120],
      ["2026-12-10T21:00:00Z", 120],
    ] as const;
    for (const [at, amount] of boundarySales) {
      const sid = randomUUID();
      await db.query(`INSERT INTO "Sale" (id,"storeId","userId","paymentMethod",total,subtotal,"createdAt") VALUES ($1,$2,$2,'CASH',$3,$3,$4)`, [sid,id,amount,at]);
      await db.query(`INSERT INTO "SaleItem" (id,"saleId","productId","productName",quantity,"unitPrice","lineTotal","vatRate","costAmount") VALUES ($1,$1,$2,'Boundary fixture',1,120,120,20,60)`, [sid,id]);
    }
    const csv = await page.request.get("/reports/export?type=financial&from=2026-12-10&to=2026-12-10");
    expect(csv.ok()).toBe(true);
    expect(await csv.text()).toContain('"KDV hariç satış geliri",200');
    expect(await csv.text()).toContain('"Brüt kâr",80');
    await db.query(`DELETE FROM "SaleItem" WHERE "saleId" IN (SELECT id FROM "Sale" WHERE "storeId"=$1 AND id<>$2)`, [id,sale]);
    await db.query(`DELETE FROM "Sale" WHERE "storeId"=$1 AND id<>$2`, [id,sale]);
    await page.goto("/insights");
    const month = page.getByText("Bu ay", { exact: true }).locator("..");
    const money = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(n);
    await expect(month).toContainText(money(100));
    await expect(month).toContainText(`Brüt kâr: ${money(40)}`);
    await db.query(`UPDATE "SaleItem" SET "costAmount"=NULL,"unitCost"=NULL WHERE id=$1`, [sale]);
    await page.reload();
    await expect(month).toContainText(money(100));
    await expect(month).toContainText("Brüt kâr: Maliyet eksik");
  } finally { await db.end(); }
});
