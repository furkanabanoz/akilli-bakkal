import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("assistant catalog is tenant scoped and cashier access is denied", async ({ browser, baseURL }) => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const store = randomUUID();
  const sibling = randomUUID();
  const password = randomUUID() + "Aa1!";
  await db.connect();
  try {
    const identity = await db.query("SELECT current_database() AS name");
    expect(identity.rows[0].name).toMatch(/^akilli_bakkal_acceptance_test_[a-f0-9]{12}$/);
    await db.query('INSERT INTO "Store"(id,name,"updatedAt") VALUES ($1,$1,now()),($2,$2,now())', [store, sibling]);
    await db.query(`INSERT INTO "Product"(id,name,"storeId","salePrice","updatedAt")
      VALUES ($1,'OnlyOwnStoreAssistantProduct',$1,10,now()),($2,'OnlySiblingAssistantProduct',$2,10,now())`, [store, sibling]);
    const passwordHash = await hash(password, 10);
    for (const role of ["MANAGER", "CASHIER"]) {
      const email = `${randomUUID()}@integration.invalid`;
      await db.query(`INSERT INTO "User"(id,name,email,"passwordHash",role,"storeId","updatedAt")
        VALUES ($1,$1,$1,$2,$3::"UserRole",$4,now())`, [email, passwordHash, role, store]);
      const context = await browser.newContext({ baseURL });
      try {
        const page = await context.newPage();
        await page.goto("/login");
        await page.getByLabel("E-posta adresi").fill(email);
        await page.getByLabel("Parola").fill(password);
        await page.getByRole("button", { name: "Giriş yap" }).click();
        await expect(page).toHaveURL(/\/$/);
        await page.goto("/smart-assistant?catalog=1");
        if (role === "MANAGER") {
          await expect(page.locator("#stock-intelligence")).toContainText("OnlyOwnStoreAssistantProduct");
          await expect(page.locator("#stock-intelligence")).not.toContainText("OnlySiblingAssistantProduct");
          await expect(page.locator("#assistant-settings")).toHaveCount(0);
        } else {
          await expect(page).toHaveURL(/\/$/);
          await expect(page.locator("#stock-intelligence")).toHaveCount(0);
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await db.end();
  }
});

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

    const response = await page.goto("/smart-assistant?budget=-500&liquidity=review&forecast=cash&capital=review");
    expect(response?.ok()).toBeTruthy();

    await expect(page.locator("#inventory")).toBeVisible();
    await expect(page.locator("#daily-brief")).toContainText("Stoksuz ürünleri kontrol edin");
    await expect(page.getByText("Finansal kayıt kapsamını tamamlayın", { exact: true }).first()).toBeVisible();
    await expect(page.locator("#inventory")).toContainText("Geçersiz bütçe");
    await expect(page.locator("#inventory")).toContainText("Bütçe geçersiz; bütçeli plan oluşturulmadı.");
    await expect(page.locator("#inventory").getByRole("link", { name: /Taslağı incele/ })).toHaveCount(0);

    await expect(page.locator("#finance")).toContainText("Eksik aylık gider bütçesi");
    await expect(page.locator("#finance")).toContainText("Hesaplanamadı");
    await expect(page.locator("#stock-intelligence")).toContainText("Net ciro ABC");

    await page.goto("/smart-assistant?budget=-500&riskWatch=review&watchLead=0#early-stock-risk");
    await expect(page.locator("#early-stock-risk")).toContainText("1–30 tam gün");
    await page.goto("/smart-assistant?budget=-500&riskWatch=review&watchLead=7#early-stock-risk");
    await expect(page.locator("#early-stock-risk")).toContainText("0 risk adayı");
    await expect(page.locator("#early-stock-risk")).toContainText("bütün stokların güvende olduğu anlamına gelmez");
    await expect(page.locator("#inventory")).toContainText("Geçersiz bütçe");
    await page.getByLabel("Sorunuz").fill("Tedarik süresinden önce hangi ürünlerin stoğu tükenebilir?");
    await page.getByRole("button", { name: "Sor", exact: true }).click();
    await expect(page.getByRole("log", { name: "Sohbet mesajları" })).toContainText("0 erken stok riski adayı");

    await page.goto("/smart-assistant?budget=0&liquidity=review");
    await expect(page.locator("#inventory")).not.toContainText("Bütçe geçersiz");
    await expect(page.locator("#inventory").getByRole("textbox", { name: /KDV hariç bütçe/ })).toHaveValue(/^0([.,]00)?$/);

    await page.goto("/smart-assistant?budget=10000&reserve=-500&commitments=100&cashGuard=1");

    const inventory = page.locator("#inventory");

    const assertProtection = async () => {
      await expect(inventory).toContainText(
        "Kasa koruma bilgileri geçersiz; satın alma planı oluşturulmadı."
      );
      await expect(inventory.getByRole("textbox", { name: "Kasa rezervi (TL)" })).toHaveValue("-500");
      await expect(inventory.getByRole("checkbox", { name: "Kasa sınırını uygula" })).toBeChecked();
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

    await page.locator("#finance > summary").click();
    await page.getByRole("link", {
      name: "Dünkü gider sapmasını incele", exact: true
    }).click();
    await expect(page).toHaveURL(/expense=review/);
    await assertProtection();

    await page.locator("#profitability > summary").click();
    await page.getByRole("link", {
      name: "Düşük marj ve eksik maliyet", exact: true
    }).click();
    await expect(page).toHaveURL(/margin=review/);
    expect(new URL(page.url()).searchParams.get("expense")).toBe("review");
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
          caret: "initial",
        });
      }
    }

    for (const [question, answer] of [
      ["Vadesi geçmiş alacaklarım ne kadar?", "belgeli gecikmiş alacak 0,00 TL"],
      ["Vadesi geçmiş tedarikçi borçlarım ne kadar?", "gecikmiş borç 0,00 TL"],
      ['"MissingProduct" tedarikçi fiyatları', "Ürün kesin olarak belirlenemedi"],
      ["Bugün işletmem nasıl gidiyor?", "Bugünkü KDV hariç net satış"],
      ["Neden bu ay daha az kâr ettim?", "Brüt kâr farkı"],
      ["Yarın hangi ürünleri sipariş etmeliyim?", "tedarik süresi ve güvenlik stoğu tanımlanmalı"],
      ["Hangi ürünlere gereksiz para bağlıyorum?", /satışsız stok adayı|Ölçülebilir stok değeri bulunamadı/],
      ["Önümüzdeki ay nakit sıkıntısı yaşar mıyım?", "30 günlük nakit riski kesin değerlendirilemiyor"],
      ["Hangi müşterilerden tahsilat yapmalıyım?", "Belgeli gecikme ve tanımlı limit aşımına göre"],
      ["Hangi tedarikçiyle çalışmak daha avantajlı?", "Kritik stok örnekleminde aynı ürün"],
      ["Kârımı artırmak için ne yapmalıyım?", "Son 30 tamamlanmış günde"],
      ["Bugün yapmam gereken en önemli üç işlem nedir?", "Stoksuz ürünleri kontrol edin"],
      ["Tedarik süresinden önce hangi ürünlerin stoğu tükenebilir?", "1–30 tam gün tedarik süresi girin"],
    ] as const) {
      await page.getByLabel("Sorunuz").fill(question);
      await page.getByRole("button", { name: "Sor", exact: true }).click();
      await expect(page.getByRole("log", { name: "Sohbet mesajları" })).toContainText(answer);
      await expect(page.getByLabel("Sorunuz")).toHaveValue("");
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

    // Verify new read-only questions against the seeded product and purchases.
    await ask("AssistantPurchaseProduct alış fiyatları?", "AssistantTestSupplier: 10 TL");
    await ask("AssistantPurchaseProduct stoğu kaç gün yeter?", "mevcut stok yaklaşık");
    await ask("AssistantPurchaseProduct ürün son 30 gün analizi", "KDV hariç net satış");

    // A valid product exists: verify that financial protection blocks it.
    await page.goto("/smart-assistant?budget=10000&reserve=-500&commitments=100");

    await expect(page.locator("#inventory")).toContainText(
      "Kasa koruma bilgileri geçersiz; satın alma planı oluşturulmadı."
    );

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Kasa koruma bilgileri geçersiz"
    );

    await expect(log.getByRole("link", {
      name: "Taslak önizlemesini aç"
    })).toHaveCount(0);

    // Explicit commitments activate protection without a checkbox.
    await page.goto("/smart-assistant?budget=10000&reserve=100&commitments=0");

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Nakit sınırı doğrulanamadı"
    );

    // A saved minimum reserve cannot be reduced by a scenario.
    await db.query(
      `UPDATE "SmartAssistantSettings" SET "cashReserve"=5000 WHERE "storeId"=$1`,
      [id]
    );

    await page.goto("/smart-assistant?budget=10000&reserve=100");

    await expect(page.locator("#inventory")).toContainText(
      "Kasa koruma bilgileri geçersiz; satın alma planı oluşturulmadı."
    );

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Kasa koruma bilgileri geçersiz"
    );

    // Verify a positive, exact gross cash limit.
    await db.query(
      `UPDATE "SmartAssistantSettings" SET "cashReserve"=2000 WHERE "storeId"=$1`,
      [id]
    );

    await db.query(
      `INSERT INTO "CashSession" (id,"storeId","openedByUserId","openingAmount")
       VALUES ($1,$1,$1,10000)`, [id]
    );

    await page.goto("/smart-assistant?budget=10000&reserve=2000&commitments=3000&cashGuard=1");

    const inventory = page.locator("#inventory");
    const grossLimit = inventory.locator("dl > div").filter({
      has: page.locator("dt").getByText("KDV dahil sınır", { exact: true })
    }).locator("dd");

    await expect(grossLimit).toHaveText(/5[.,]?000[.,]00/);

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Rezerv ve bilinen ödemeler sonrası KDV dahil sınır:"
    );

    await expect(log).toContainText(/KDV dahil sınır:.*5[.,]?000[.,]00/);
    await expect(log).toContainText("AssistantPurchaseProduct");

    const planLink = log.getByRole("link", {
      name: "Satın alma planına git"
    });

    await expect(planLink).toHaveCount(1);

    const planHref = await planLink.getAttribute("href");
    const params = new URL(planHref!, page.url()).searchParams;

    expect(params.get("budget")).toBe("10000.00");
    expect(params.get("reserve")).toBe("2000");
    expect(params.get("commitments")).toBe("3000");
    expect(params.get("cashGuard")).toBe("1");
    expect(params.get("lead")).toBe("7");
    expect(params.get("safety")).toBe("5");

    await planLink.click();
    await expect(grossLimit).toHaveText(/5[.,]?000[.,]00/);

    // Recommendation actions must preserve the financial scenario.
    const taskCenter = page.locator("#recommendations");
    const stockTask = taskCenter.locator("article").filter({
      has: page.locator('input[name="recommendation"][value="stock:empty"]')
    });

    await expect(stockTask).toHaveCount(1);
    await expect(taskCenter.locator('input[name="recommendation"][value="stock:threshold"]')).toHaveCount(0);

    await stockTask.getByRole("button", {
      name: "Okundu işaretle", exact: true
    }).click();

    await expect(page).toHaveURL(/#recommendations$/);

    const taskParams = new URL(page.url()).searchParams;

    expect(taskParams.get("budget")).toMatch(/^10000(?:\.00)?$/);
    expect(taskParams.get("reserve")).toBe("2000");
    expect(taskParams.get("commitments")).toBe("3000");
    expect(taskParams.get("cashGuard")).toBe("1");
    expect(taskParams.get("lead")).toBe("7");
    expect(taskParams.get("safety")).toBe("5");

    await expect(grossLimit).toHaveText(/5[.,]?000[.,]00/);

    const states = await db.query(
      `SELECT status FROM "SmartRecommendationState"
       WHERE "storeId"=$1 AND "userId"=$1
       AND fingerprint='stock:empty'`, [id]
    );

    expect(states.rows).toEqual([{ status: "READ" }]);

    // All available cash is reserved: no purchase may be suggested.
    await page.goto("/smart-assistant?budget=10000&reserve=2000&commitments=8000&cashGuard=1");

    await expect(grossLimit).toHaveText(/^0[.,]00\s*TL$/);

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Fiyatı doğrulanmış ve plan sınırına uyan kalem bulunamadı."
    );

    await expect(log).not.toContainText("AssistantPurchaseProduct");

    await expect(inventory.getByRole("link", {
      name: /Taslağı incele|Taslak önizlemesini aç/i
    })).toHaveCount(0);

    // Automatic protection includes recurring fixed expense budgets.
    await db.query(
      `INSERT INTO "ExpenseCategory" (id,"storeId",name,"updatedAt")
       VALUES ($1,$1,'AssistantFixedExpense',now())`, [id]
    );

    const months = await db.query(`
      SELECT to_char(now() AT TIME ZONE 'Europe/Istanbul','YYYY-MM') AS current,
             to_char((now() AT TIME ZONE 'Europe/Istanbul') + interval '1 month','YYYY-MM') AS next,
             to_char((now() AT TIME ZONE 'Europe/Istanbul') + interval '30 days','YYYY-MM') AS horizon
    `);

    const currentMonth = months.rows[0].current;
    const nextMonth = months.rows[0].next;
    const crossesMonth = months.rows[0].horizon !== currentMonth;
    const expectedLimit = crossesMonth
      ? /5[.,]?500[.,]00 TL/
      : /7[.,]?000[.,]00 TL/;

    for (const [month, amount] of [
      [currentMonth, 1000],
      [nextMonth, 1500],
    ]) {
      await db.query(
        `INSERT INTO "MonthlyPlan" ("storeId",month)
         VALUES ($1,$2)`, [id,month]
      );

      await db.query(
        `INSERT INTO "ExpenseBudget"
         ("storeId",month,"categoryId",amount,fixed,recurring)
         VALUES ($1,$2,$1,$3,true,true)`, [id,month,amount]
      );
    }

    await page.goto("/smart-assistant?budget=10000&reserve=2000");

    await expect(grossLimit).toHaveText(expectedLimit);

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Rezerv ve bilinen ödemeler sonrası KDV dahil sınır:"
    );

    await expect(log).toContainText(expectedLimit);
    await expect(log).toContainText("AssistantPurchaseProduct");

    // Missing future expense coverage must block automatic planning.
    await db.query(
      `DELETE FROM "ExpenseBudget"
       WHERE "storeId"=$1 AND month=$2`, [id,crossesMonth ? nextMonth : currentMonth]
    );

    await page.goto("/smart-assistant?budget=10000&reserve=2000");

    await expect(grossLimit).toHaveText("Hesaplanamadı");

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Nakit sınırı doğrulanamadı"
    );

    await expect(log).not.toContainText("AssistantPurchaseProduct");

    // Restore the original fixture and verify the valid purchase path.
    await db.query(
      `UPDATE "SmartAssistantSettings" SET "cashReserve"=NULL WHERE "storeId"=$1`,
      [id]
    );

    await page.goto("/smart-assistant?budget=10000");

    await ask(
      "10.000 TL bütçeyle hangi ürünleri almalıyım?",
      "Tahmini toplam"
    );

    await expect(log).toContainText("AssistantPurchaseProduct");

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
