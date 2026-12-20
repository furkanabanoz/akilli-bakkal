import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("owner previews a scoped CSV and records the opening difference once", async ({ page }) => {
  const id = randomUUID();
  const password = randomUUID();
  const email = `${id}@integration.invalid`;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id,name,"accountingStatus","updatedAt") VALUES ($1,$1,\'PREPARING\',NOW())', [id]);
    await db.query('INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt") VALUES ($1,$1,$2,$3,\'OWNER\',$1,NOW())',
      [id, email, await hash(password, 10)]);
    await db.query('INSERT INTO "Customer" (id,name,"storeId","updatedAt") VALUES ($1,\'Devir müşterisi\',$1,NOW())', [id]);
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/accounting");
    await page.getByText("Müşteri ve tedarikçi devir bakiyeleri", { exact: true }).click();
    await page.getByLabel("CSV dosyası").setInputFiles({
      name: "devir.csv", mimeType: "text/csv", buffer: Buffer.from(`type;id;balance\nCUSTOMER;${id};150,50`),
    });
    await page.getByLabel("Açılış gerekçesi").fill("İmzalı deneme açılış listesi");
    await page.getByRole("button", { name: "Önizle", exact: true }).click();
    const preview = page.getByRole("region", { name: "Devir önizlemesi" });
    await expect(preview.getByText("150,50", { exact: true })).toBeVisible();
    const check = () => db.query('SELECT balance::text FROM "Customer" WHERE id=$1', [id]);
    expect((await check()).rows).toEqual([{ balance: "0.00" }]);
    await page.getByRole("button", { name: "Önizlemeyi onayla ve kaydet" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 bakiye farkı işlendi." })).toBeVisible();
    expect((await check()).rows).toEqual([{ balance: "150.50" }]);
    const journals = await db.query('SELECT count(*)::int AS count FROM "JournalEntry" WHERE "storeId"=$1', [id]);
    expect(journals.rows).toEqual([{ count: 1 }]);
    // The full activation workflow is exercised by the PostgreSQL integration suite.
    await db.query('UPDATE "Store" SET "accountingStatus"=\'ACTIVE\',"accountingActivatedAt"=NOW() WHERE id=$1', [id]);
    await page.reload();
    await page.getByText("Mevcut cari devri düzelt", { exact: true }).click();
    await page.locator("details").filter({ has: page.getByText("Mevcut cari devri düzelt", { exact: true }) })
      .getByLabel("Cari kimliği").fill(id);
    await page.getByLabel("Hedef bakiye (TL)").fill("0");
    await page.getByLabel("Açılış gerekçesi").fill("İmzalı deneme ters kayıt talebi");
    await page.getByRole("button", { name: "Önizle", exact: true }).click();
    await expect(preview.getByText("150,50", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Önizlemeyi onayla ve kaydet" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 bakiye farkı işlendi." })).toBeVisible();
    expect((await check()).rows).toEqual([{ balance: "0.00" }]);
    expect((await db.query('SELECT count(*)::int AS count FROM "JournalEntry" WHERE "storeId"=$1', [id])).rows)
      .toEqual([{ count: 2 }]);
    const position = page.getByRole("group", { name: "Pozisyon oluştur" });
    await position.getByLabel("Cari kimliği").fill(id);
    await position.locator('select[name="origin"]').selectOption("BANK");
    await position.getByLabel("Belge referansı / inceleme gerekçesi").fill("E2E sipariş avansı");
    await position.getByLabel("Tutar (TL)").fill("25");
    await position.getByRole("button", { name: "Kaydet" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Cari pozisyon işlemi kaydedildi." })).toBeVisible();
    await expect(page.getByText(/E2E sipariş avansı · Sipariş avansı/)).toBeVisible();
    const journal = await db.query(`
      SELECT a.code, (l.debit-l.credit)::text AS net FROM "JournalLine" l
      JOIN "ChartOfAccount" a ON a.id=l."accountId"
      JOIN "JournalEntry" j ON j.id=l."journalEntryId"
      WHERE j."storeId"=$1 AND j."idempotencyKey" LIKE 'PARTY_POSITION:%' ORDER BY a.code
    `, [id]);
    expect(journal.rows).toEqual([{ code: "102", net: "25.00" }, { code: "340", net: "-25.00" }]);
  } finally { await db.end(); }
});
