import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("assistant budget safety and responsive financial presentation", async ({ page }) => {
  test.setTimeout(120000);

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID();
  const email = id + "@integration.invalid";
  const password = randomUUID() + "Aa1!";

  await db.connect();

  try {
    const identity = await db.query("SELECT current_database() AS name");
    expect(identity.rows[0].name).toMatch(/^akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);

    await db.query(
      `INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt")
       VALUES ($1,$1,now(),'ACTIVE',now())`, [id]
    );

    await db.query(
      `INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt")
       VALUES ($1,$1,$2,$3,'OWNER',$1,now())`,
      [id, email, await hash(password,10)]
    );

    await db.query(
      `INSERT INTO "Product" (id,name,"storeId","salePrice","purchasePrice","updatedAt")
       VALUES ($1,'AssistantTestProduct',$1,20,10,now())`, [id]
    );

    await db.query(
      `INSERT INTO "Inventory" (id,"productId","storeId","averageCost","inventoryValue","updatedAt")
       VALUES ($1,$1,$1,0,0,now())`, [id]
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);

    const response = await page.goto("/smart-assistant?budget=-500&liquidity=review");
    expect(response?.ok()).toBeTruthy();

    await expect(page.locator("#inventory")).toBeVisible();
    await expect(page.locator("#inventory")).toContainText("Geçersiz bütçe");
    await expect(page.locator("#inventory")).toContainText("Bütçe geçersiz; bütçeli plan oluşturulmadı.");
    await expect(page.locator("#inventory").getByRole("link", { name: /Taslağı incele/ })).toHaveCount(0);

    await expect(page.locator("#finance")).toContainText("Eksik aylık gider bütçesi");
    await expect(page.locator("#finance")).toContainText("Hesaplanamadı");

    await page.goto("/smart-assistant?budget=0&liquidity=review");
    await expect(page.locator("#inventory")).not.toContainText("Bütçe geçersiz");
    await expect(page.locator("#inventory input[name=budget]")).toHaveValue(/^0([.,]00)?$/);

    await page.goto("/smart-assistant?budget=10000&reserve=-500&commitments=100&cashGuard=1");

    const inventory = page.locator("#inventory");

    const assertProtection = async () => {
      await expect(inventory).toContainText(
        "Kasa koruma bilgileri geçersiz; satın alma planı oluşturulmadı."
      );
      await expect(inventory.locator('input[name="reserve"]')).toHaveValue("-500");
      await expect(inventory.locator('input[name="cashGuard"]')).toBeChecked();
      await expect(inventory.getByRole("link", {
        name: /Taslağı incele|Taslak önizlemesini aç/i
      })).toHaveCount(0);

      const params = new URL(page.url()).searchParams;
      expect(params.get("budget")).toBe("10000");
      expect(params.get("reserve")).toBe("-500");
      expect(params.get("commitments")).toBe("100");
      expect(params.get("cashGuard")).toBe("1");
    };

    await assertProtection();

    await page.getByRole("button", { name: "Yenile", exact: true }).click();
    await assertProtection();

    await page.getByRole("link", {
      name: "Dünkü gider sapmasını incele", exact: true
    }).click();
    await expect(page).toHaveURL(/expense=review/);
    await assertProtection();

    await page.getByRole("link", {
      name: "Düşük marj ve eksik maliyet", exact: true
    }).click();
    await expect(page).toHaveURL(/margin=review/);
    await assertProtection();

    await page.goto("/smart-assistant?budget=10000&reserve=100&commitments=0&cashGuard=1&cashGuard=0");

    await expect(inventory).toContainText(
      "Kasa koruma bilgileri geçersiz; satın alma planı oluşturulmadı."
    );

    await expect(inventory.getByRole("link", {
      name: /Taslağı incele|Taslak önizlemesini aç/i
    })).toHaveCount(0);

    await page.goto("/smart-assistant?budget=0&liquidity=review");

    for (const width of [390, 768, 1366]) {
      await page.setViewportSize({ width, height: 900 });

      for (const dark of [false, true]) {
        await page.evaluate(value => {
          localStorage.setItem("akilli-bakkal-theme", value ? "dark" : "light");
          document.documentElement.classList.toggle("dark", value);
        }, dark);

        await expect.poll(() => page.evaluate(
          () => document.documentElement.scrollWidth
        )).toBeLessThanOrEqual(width);

        await page.screenshot({
          path: test.info().outputPath(`assistant-${width}-${dark ? "dark" : "light"}.png`),
          fullPage: true,
          animations: "disabled",
        });
      }
    }

    const orders = await db.query(
      `SELECT count(*)::int AS count FROM "ProcurementOrder" WHERE "storeId"=$1`,
      [id]
    );
    expect(orders.rows[0].count).toBe(0);
  } finally {
    await db.end();
  }
});


test("assistant signed purchase and conversation", async ({ page }) => {
  test.setTimeout(120000);

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID();
  const email = id + "@integration.invalid";
  const password = randomUUID() + "Aa1!";

  await db.connect();

  try {
    const identity = await db.query("SELECT current_database() AS name");
    expect(identity.rows[0].name).toMatch(/^akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);

    await db.query(
      `INSERT INTO "Store" (id,name,"updatedAt","accountingStatus","accountingActivatedAt")
       VALUES ($1,$1,now(),'ACTIVE',now())`, [id]
    );

    await db.query(
      `INSERT INTO "User" (id,name,email,"passwordHash",role,"storeId","updatedAt")
       VALUES ($1,$1,$2,$3,'OWNER',$1,now())`,
      [id,email,await hash(password,10)]
    );

    await db.query(
      `INSERT INTO "Product" (id,name,"storeId","salePrice","purchasePrice","minStock","vatRate","createdAt","updatedAt")
       VALUES ($1,'AssistantPurchaseProduct',$1,20,10,5,20,now()-interval '60 days',now())`, [id]
    );

    await db.query(
      `INSERT INTO "Inventory" (id,"productId","storeId",quantity,"averageCost","inventoryValue","updatedAt")
       VALUES ($1,$1,$1,0,10,0,now())`, [id]
    );

    await db.query(
      `INSERT INTO "Supplier" (id,"storeId",name,"updatedAt")
       VALUES ($1,$1,'AssistantTestSupplier',now())`, [id]
    );

    await db.query(
      `INSERT INTO "SmartAssistantSettings" ("storeId","leadTimeDays","safetyStock")
       VALUES ($1,7,5)`, [id]
    );

    await db.query(
      `INSERT INTO "Purchase" (id,"storeId","supplierId","userId",total,"paidAmount","createdAt")
       VALUES ($1,$1,$1,$1,1200,1200,now()-interval '45 days')`, [id]
    );

    await db.query(
      `INSERT INTO "PurchaseItem" (id,"purchaseId","productId","productName",unit,quantity,"unitCost","lineTotal","netAmount","vatRate")
       VALUES ($1,$1,$1,'AssistantPurchaseProduct','PIECE',100,10,1200,1000,20)`, [id]
    );

    for (let day = 1; day <= 40; day++) {
      const sale = randomUUID();

      await db.query(
        `INSERT INTO "Sale" (id,"storeId","userId","paymentMethod",total,"createdAt")
         VALUES ($1,$2,$2,'CASH',40,now()-($3::int * interval '1 day'))`,
        [sale,id,day]
      );

      await db.query(
        `INSERT INTO "SaleItem" (id,"saleId","productId","productName",quantity,"unitPrice","lineTotal","vatRate","unitCost","costAmount")
         VALUES ($1,$1,$2,'AssistantPurchaseProduct',2,20,40,20,10,20)`,
        [sale,id]
      );
    }

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/smart-assistant?budget=10000");

    const log = page.getByRole("log", { name: "Sohbet mesajları" });

    const ask = async (question: string, answer: string) => {
      await page.getByLabel("Sorunuz").fill(question);
      await page.getByRole("button", { name: "Sor", exact: true }).click();
      await expect(log).toContainText(answer, { timeout: 30000 });
      await expect(page.getByLabel("Sorunuz")).toHaveValue("");
    };

    await ask(
      "-500 TL bütçeyle hangi ürünleri almalıyım?",
      "Bu soruyu güvenilir biçimde yanıtlayamıyorum"
    );

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Tahmini toplam"
    );

    await expect(log).toContainText("AssistantPurchaseProduct");
    await expect(log).toContainText("Sipariş oluşturulmadı.");

    await ask("Taslağı hazırla", "Taslak önizlemesini aç");

    const link = log.getByRole("link", { name: "Taslak önizlemesini aç" });
    await expect(link).toHaveCount(1);

    const href = await link.getAttribute("href");
    expect(href).toContain("assistantProof=");

    await link.click();
    await expect(page.getByRole("heading", {
      name: "Satın alma taslağını incele"
    })).toBeVisible();

    await expect(page.locator('select[name="supplierId"]')).toHaveValue(id);
    await expect(page.locator('select[name="productId"]').first()).toHaveValue(id);

    const quantity = await page.locator('input[name="quantity"]').first().inputValue();
    expect(Number(quantity)).toBeGreaterThan(0);

    const before = await db.query(
      `SELECT count(*)::int AS count FROM "ProcurementOrder" WHERE "storeId"=$1`, [id]
    );
    expect(before.rows[0].count).toBe(0);

    await page.getByLabel("Sipariş numarası").fill("ASSISTANT-E2E-1");
    await page.getByRole("button", { name: "Taslak oluştur" }).click();
    await expect(page.getByRole("status").filter({
      hasText: "Sipariş kaydedildi."
    })).toBeVisible();

    await page.goto(href!);
    await page.getByLabel("Sipariş numarası").fill("ASSISTANT-E2E-2");
    await page.getByRole("button", { name: "Taslak oluştur" }).click();

    await expect(page).toHaveURL(/error=proof-or-duplicate/);

    const orders = await db.query(
      `SELECT status FROM "ProcurementOrder" WHERE "storeId"=$1`, [id]
    );
    expect(orders.rows).toEqual([{ status: "DRAFT" }]);

    const proofs = await db.query(
      `SELECT count(*)::int AS count FROM "AssistantDraftConsumption" WHERE "storeId"=$1`, [id]
    );
    expect(proofs.rows[0].count).toBe(1);

  } finally {
    await db.end();
  }
});
