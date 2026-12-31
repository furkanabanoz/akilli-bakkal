import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";

// Run through scripts/test-procurement.mjs, which validates the physical disposable PostgreSQL cluster.
// This fixture intentionally persists until the disposable cluster is removed: SaaS billing history is append-only.
test.use({ serviceWorkers: "block", storageState: { cookies: [], origins: [] } });

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("E-posta adresi").fill(email);
  await page.getByLabel("Parola").fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login(?:\?.*)?$/);
}

async function noHorizontalOverflow(page: Page) {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
}

const displayMoney = (minor: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(minor / 100);

test("public catalog uses published latest prices; owner portal isolates historical payments, roles and mobile layout", async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  if (!baseURL || !process.env.DATABASE_URL) throw new Error("Use the disposable local PostgreSQL E2E harness.");
  const url = new URL(process.env.DATABASE_URL);
  // The runner verifies physical identity before migration. Refuse non-acceptance URLs here too.
  const nativeFixture = /^\/akilli_bakkal_acceptance_test_[a-f0-9]{12}$/.test(url.pathname);
  const prismaDevFixture = process.env.AKILLI_BAKKAL_TEST_RUN === "1" && /^akilli-bakkal-test-\d+-[a-f0-9]{8}$/.test(process.env.AKILLI_BAKKAL_TEST_SERVER ?? "") && url.pathname === "/template1" && url.username === "postgres" && url.password === "postgres";
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !["127.0.0.1", "localhost"].includes(url.hostname) || (!nativeFixture && !prismaDevFixture)) throw new Error("Refusing non-disposable database.");
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const id = () => randomUUID();
  const suffix = id().slice(0, 8);
  const ownStore = id(), foreignStore = id(), legacyStore = id(), pendingStore = id();
  const shownPlan = id(), hiddenPlan = id(), oldPrice = id(), latestPrice = id(), yearlyPrice = id(), privatePrice = id();
  const ownSubscription = id(), foreignSubscription = id(), actor = id();
  const ownPayment = id(), ownReversed = id(), foreignPayment = id();
  const publicName = `Ticari paket ${suffix}`, privateName = `Gizli paket ${suffix}`;
  const publicCode = `PUBLIC-${suffix.toUpperCase()}`, privateCode = `HIDDEN-${suffix.toUpperCase()}`;
  const ownerEmail = `${id()}@integration.invalid`, foreignEmail = `${id()}@integration.invalid`, managerEmail = `${id()}@integration.invalid`, cashierEmail = `${id()}@integration.invalid`, legacyEmail = `${id()}@integration.invalid`, pendingEmail = `${id()}@integration.invalid`;
  const pwd = `${id()}Aa1!`;
  const passwordHash = await hash(pwd, 10);
  const previous = new Date(Date.now() - 3 * 86400000), started = new Date(Date.now() - 86400000), ended = new Date(Date.now() + 28 * 86400000);
  const entitlements = JSON.stringify({ maxUsers: 5, maxProducts: 2500, modules: ["POS", "INVENTORY", "CASH"] });
  const ownAmount = 131177, foreignAmount = 152299, latestAmount = 163399, annualAmount = 174499;
  const reversedAmount = latestAmount;
  const nextEnded = new Date(ended.getTime() + 30 * 86400000);
  const ownerName = `Ana mağaza ${suffix}`, foreignName = `Yabancı mağaza ${suffix}`;
  await db.connect();
  let dbOpen = true;
  try {
    await db.query(`INSERT INTO "Store" (id, name, "saasLegacyAccess", "updatedAt") VALUES ($1,$2,false,NOW()), ($3,$4,false,NOW()), ($5,'Legacy E2E',true,NOW()), ($6,'Pending E2E',false,NOW())`, [ownStore, ownerName, foreignStore, foreignName, legacyStore, pendingStore]);
    for (const [email, role, store] of [[ownerEmail, "OWNER", ownStore], [foreignEmail, "OWNER", foreignStore], [managerEmail, "MANAGER", ownStore], [cashierEmail, "CASHIER", ownStore], [legacyEmail, "OWNER", legacyStore], [pendingEmail, "OWNER", pendingStore]]) {
      await db.query(`INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1,$2,$2,$3,$4,true,true,0,$5,NOW())`, [id(), email, passwordHash, role, store]);
    }
    await db.query(`INSERT INTO "SaasPlan" (id,code,name,enabled,"updatedAt") VALUES ($1,$2,$3,true,NOW()), ($4,$5,$6,false,NOW())`, [shownPlan, publicCode, publicName, hiddenPlan, privateCode, privateName]);
    for (const [price, plan, version, interval, amount] of [[oldPrice, shownPlan, 1, "MONTH", ownAmount], [latestPrice, shownPlan, 2, "MONTH", latestAmount], [yearlyPrice, shownPlan, 1, "YEAR", annualAmount], [privatePrice, hiddenPlan, 1, "MONTH", foreignAmount]]) {
      await db.query(`INSERT INTO "SaasPlanPrice" (id,"planId",version,interval,"amountMinor",entitlements) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`, [price, plan, version, interval, amount, entitlements]);
    }
    await db.query(`INSERT INTO "SaasSubscription" (id,"storeId","priceId",state,"accessUntil","updatedAt") VALUES ($1,$2,$3,'ACTIVE',$4,NOW()), ($5,$6,$7,'ACTIVE',$4,NOW())`, [ownSubscription, ownStore, oldPrice, ended, foreignSubscription, foreignStore, privatePrice]);
    await db.query(`INSERT INTO "SaasPlatformAdmin" (id,"identityIssuer","identitySubject",active,"updatedAt") VALUES ($1,'synthetic-e2e',$2,true,NOW())`, [actor, `private-admin-identity-${suffix}`]);
    for (const [payment, subscription, price, amount, periodStart, periodEnd, priorState, priorAccess, priorPrice] of [[ownPayment, ownSubscription, oldPrice, ownAmount, started, ended, "TRIAL", previous, oldPrice], [ownReversed, ownSubscription, latestPrice, reversedAmount, ended, nextEnded, "ACTIVE", ended, oldPrice], [foreignPayment, foreignSubscription, privatePrice, foreignAmount, started, ended, "TRIAL", previous, privatePrice]]) {
      await db.query(`INSERT INTO "SaasPayment" (id,"subscriptionId","priceId","recordedById","bankReference","idempotencyKey","amountMinor","receivedAt","periodStart","periodEnd","previousState","previousAccessUntil","previousPriceId") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [payment, subscription, price, actor, `private-bank-reference-${payment}`, id(), amount, started, periodStart, periodEnd, priorState, priorAccess, priorPrice]);
    }
    await db.query(`INSERT INTO "SaasPaymentReversal" (id,"paymentId","recordedById",reason) VALUES ($1,$2,$3,$4)`, [id(), ownReversed, actor, "Private operator correction"]);

    if (process.env.SAAS_BILLING_ENABLED !== "true") {
      const productId = id();
      await db.query('INSERT INTO "Product" (id,name,"storeId","salePrice","updatedAt") VALUES ($1,$2,$3,40,now())', [productId, "Onboarding product", ownStore]);
      await db.query('INSERT INTO "Inventory" (id,"productId","storeId",quantity,"updatedAt") VALUES ($1,$2,$3,5,now())', [id(), productId, ownStore]);
    }
    await db.end();
    dbOpen = false;
    await page.goto("/tanitim");
    await expect(page.getByRole("heading", { name: /mağazanız/i })).toBeVisible();
    if (process.env.SAAS_BILLING_ENABLED !== "true") {
      const offer = page.getByTestId("free-access-plan");
      await expect(offer).toContainText("₺0");
      await expect(offer).toContainText("deneme bitişi yok");
      await expect(page.getByTestId("public-plan")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Ücretsiz başla" })).toHaveAttribute("href", "/register");
      await noHorizontalOverflow(page);
      await page.screenshot({path: testInfo.outputPath("saas-free-marketing-desktop.png"), fullPage:true});
      await login(page, ownerEmail, pwd);
      await page.goto("/subscription");
      await expect(page.getByTestId("free-owner-access")).toContainText("Ücretsiz kullanım etkin");
      const setup = page.getByTestId("owner-onboarding");
      await expect(setup.getByTestId("onboarding-progress")).toHaveText("2 / 4 adım");
      await expect(setup.getByTestId("onboarding-product")).toContainText("Tamamlandı");
      await expect(setup.getByTestId("onboarding-cash")).toContainText("Bekliyor");
      await expect(setup.getByRole("link", { name: "Sıradaki öneri: Kasa yönetimine git" })).toHaveAttribute("href", "/cash");
      await expect(page.getByTestId("configured-bank-iban")).toHaveCount(0);
      const oldReceipts = page.getByTestId("subscription-payment");
      await expect(oldReceipts).toHaveCount(2);
      await expect(oldReceipts.filter({ hasText: displayMoney(ownAmount) })).toHaveCount(1);
      await expect(oldReceipts.filter({ hasText: displayMoney(foreignAmount) })).toHaveCount(0);
      await noHorizontalOverflow(page);
      await page.screenshot({path: testInfo.outputPath("saas-free-owner-desktop.png"), fullPage:true});
      const newContext = await browser.newContext({baseURL, serviceWorkers: "block"});
      try {
        const newOwner = await newContext.newPage();
        await login(newOwner, pendingEmail, pwd);
        await newOwner.goto(`/subscription?storeId=${ownStore}`);
        await expect(newOwner.getByTestId("free-owner-access")).toContainText("Tam erişim");
        await expect(newOwner.getByTestId("onboarding-progress")).toHaveText("1 / 4 adım");
        await expect(newOwner.getByTestId("onboarding-product")).toContainText("Bekliyor");
        await expect(newOwner.getByRole("link", { name: "Sıradaki öneri: Ürünleri yönet" })).toHaveAttribute("href", "/products");
        await expect(newOwner.getByTestId("subscription-payment")).toHaveCount(0);
      } finally { await newContext.close(); }
      return;
    }

    const cards = page.getByTestId("public-plan").filter({ has: page.getByRole("heading", { name: publicName, exact: true }) });
    await expect(cards).toHaveCount(2);
    await expect(cards.filter({ hasText: displayMoney(latestAmount) })).toHaveCount(1);
    await expect(cards.filter({ hasText: displayMoney(annualAmount) })).toHaveCount(1);
    await expect(page.getByRole("heading", { name: privateName })).toHaveCount(0);
    await expect(cards.filter({ hasText: displayMoney(ownAmount) })).toHaveCount(0);
    await expect(page.getByText(/private-admin-identity|private-bank-reference|Yabancı mağaza/)).toHaveCount(0);
    await noHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath("saas-marketing-desktop.png"), fullPage: true });
    await page.getByRole("link", { name: "Paketleri incele" }).click();
    await expect.poll(() => new URL(page.url()).hash).toBe("#paketler");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath("saas-marketing-mobile.png"), fullPage: true });
    await page.goto("/subscription");
    await expect(page).toHaveURL(/\/login(?:\?.*)?$/);

    await login(page, ownerEmail, pwd);
    await page.goto(`/subscription?storeId=${foreignStore}&subscriptionId=${foreignSubscription}`);
    const main = page.locator('main[data-ui-page="subscription"]');
    await expect(main.getByTestId("owner-onboarding")).toHaveCount(0);
    await expect(main.getByRole("heading", { name: "Aboneliğim", exact: true })).toBeVisible();
    await expect(main).toContainText(ownerName);
    await expect(main).toContainText(publicName);
    await expect(main).toContainText(displayMoney(ownAmount));
    const rows = main.getByTestId("subscription-payment");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: displayMoney(reversedAmount) })).toContainText("Ters kayıt ile düzeltildi");
    await expect(rows.filter({ hasText: displayMoney(ownAmount) })).toContainText("Doğrulandı");
    await expect(main).not.toContainText(privateName);
    await expect(main).not.toContainText(foreignName);
    await expect(main).not.toContainText(displayMoney(foreignAmount));
    await expect(main).not.toContainText("Private operator correction");
    await expect(main).not.toContainText("private-bank-reference");
    await noHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath("saas-owner-desktop.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("saas-owner-mobile-dark.png"), fullPage: true });
    if (process.env.SAAS_ENFORCE_SUBSCRIPTIONS === "true") {
      // The owner has POS, inventory and cash, not premium reports or assistant.
      // Direct URLs and the nested Intelligence tab must not bypass package rights.
      for (const premiumRoute of ["/smart-assistant", "/intelligence?view=assistant", "/insights"]) {
        await page.goto(premiumRoute);
        await expect(page).toHaveURL(/\/subscription-required\?reason=module$/);
      }
      // Financial history and the regular historical report remain recoverable.
      await page.goto("/reports");
      await expect(page.getByRole("heading", { name: "Satış ve İşletme Raporları" })).toBeVisible();
    }


    for (const email of [managerEmail, cashierEmail]) {
      const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
      try {
        const rejected = await context.newPage();
        await login(rejected, email, pwd);
        await rejected.goto("/subscription");
        await expect(rejected).not.toHaveURL(/\/subscription(?:\?.*)?$/);
        await expect(rejected.locator('main[data-ui-page="subscription"]')).toHaveCount(0);
      } finally { await context.close(); }
    }
    for (const [email, expectedText] of [[legacyEmail, "önceki sürümden gelen erişimi korunuyor"], [pendingEmail, "ticari paket kaydı platform yönetimince henüz tamamlanmamış"]]) {
      const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
      try {
        const unenrolled = await context.newPage();
        await login(unenrolled, email, pwd);
        await unenrolled.goto("/subscription");
        await expect(unenrolled.locator('main[data-ui-page="subscription"]')).toContainText(expectedText);
        await expect(unenrolled.getByTestId("subscription-payment")).toHaveCount(0);
        await expect(unenrolled.getByTestId("configured-bank-iban")).toHaveCount(0);
      } finally { await context.close(); }
    }
  } finally { if (dbOpen) await db.end(); }
});

test("platform management stays separate and disabled by default", async ({ page }) => {
  await page.goto("/platform");
  await expect(page).toHaveURL(/\/platform\/login(?:\?.*)?$/);
  await expect(page.getByRole("heading", { name: "Platform yönetimine giriş" })).toBeVisible();
  if (process.env.SAAS_PLATFORM_ENABLED !== "true") {
    await expect(page.getByRole("main").getByRole("status")).toContainText("Platform yönetimi şu anda etkin değil");
    await expect(page.locator('input[name="subject"]')).toHaveCount(0);
  }
  await expect(page.locator('main')).toContainText("İşletme hesabınızla giriş yapamazsınız");
});
