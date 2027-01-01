import { test, expect, type Locator, type Page } from "@playwright/test";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { Pool, type QueryResultRow } from "pg";
import { encryptTotpSecret, hashAdminPassword, mfaKeyFromEnv, PLATFORM_IDENTITY_ISSUER } from "../../src/lib/saas/admin-auth-crypto";
import "../integration/safety";

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
async function row<T extends QueryResultRow>(sql: string, values: unknown[] = []): Promise<T> {
  const result = await db.query<T>(sql, values);
  if (result.rows.length !== 1) throw new Error("Expected exactly one isolated database row.");
  return result.rows[0];
}
async function count(sql: string, values: unknown[] = []) { return Number((await row<{ count: string }>(sql, values)).count); }
type Plan = { id: string; enabled: boolean };
type Price = { id: string; amountMinor: number; currency: string; interval: string; version: number };
type Subscription = { id: string; storeId: string; priceId: string; state: string; accessUntil: Date; graceUntil: Date | null };
type Receipt = { id: string; amountMinor: number; previousState: string; previousAccessUntil: Date };
const planByCode = (code: string) => row<Plan>('SELECT id, enabled FROM "SaasPlan" WHERE code=$1', [code]);
const priceByPlan = (planId: string) => row<Price>('SELECT * FROM "SaasPlanPrice" WHERE "planId"=$1', [planId]);
const subscriptionByStore = (storeId: string) => row<Subscription>('SELECT * FROM "SaasSubscription" WHERE "storeId"=$1', [storeId]);
const sessionCount = (adminId: string) => count('SELECT count(*) FROM "SaasPlatformSession" WHERE "adminId"=$1', [adminId]);
const seed = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // synthetic RFC test fixture only
const seedBytes = Buffer.from("12345678901234567890");
const key = mfaKeyFromEnv(process.env.SAAS_PLATFORM_MFA_KEY);
if (!key || process.env.SAAS_PLATFORM_E2E !== "1") throw new Error("Missing isolated platform test configuration.");

function codeAt(step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", seedBytes).update(counter).digest();
  return ((hmac.readUInt32BE(hmac[19] & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}
function correctCode() { return codeAt(Math.floor(Date.now() / 30_000)); }
function incorrectCode() {
  const step = Math.floor(Date.now() / 30_000);
  const accepted = [-2, -1, 0, 1, 2].map(n => codeAt(step + n));
  return Array.from({ length: 10 }, (_, n) => `${n}`.repeat(6)).find(n => !accepted.includes(n))!;
}
async function openDetails(details: Locator) {
  await expect(details).toBeVisible();
  if (!(await details.evaluate(el => el.hasAttribute("open")))) await details.locator("summary").click();
}
async function assertWidth(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}
async function submitAndConfirm(form: Locator, name: string) {
  await form.getByRole("button", { name, exact: true }).click();
  // Revalidation may replace the form node, so confirm durable effect separately afterwards.
}

test.afterAll(async () => db.end());

test("isolated Super Admin MFA and complete platform billing browser workflow", async ({ page }, testInfo) => {
  test.skip(process.env.SAAS_BILLING_ENABLED !== "true", "Paid-mode fixture only");
  const suffix = randomBytes(5).toString("hex");
  const adminSubject = `browser-admin-${suffix}`;
  const password = `Synthetic Browser ${randomBytes(12).toString("hex")}!`;
  const admin = await row<{ id: string }>('INSERT INTO "SaasPlatformAdmin" (id, "identityIssuer", "identitySubject", active, "passwordHash", "totpSecretCiphertext", "updatedAt") VALUES ($1,$2,$3,true,$4,$5,NOW()) RETURNING id', [randomUUID(), PLATFORM_IDENTITY_ISSUER, adminSubject, await hashAdminPassword(password), encryptTotpSecret(seed, adminSubject, key)]);
  const storeName = `Tarayıcı Mağazası ${suffix}`;
  const store = await row<{ id: string }>('INSERT INTO "Store" (id, name, "saasLegacyAccess", "updatedAt") VALUES ($1,$2,false,NOW()) RETURNING id', [randomUUID(), storeName]);
  const planName = `Pilot Paket ${suffix}`;
  const planCode = `BROWSER-${suffix.toUpperCase()}`;
  const reference = `E2E-${suffix}`;

  await test.step("unauthenticated requests redirect; wrong TOTP fails before real MFA success", async () => {
    await page.goto("/platform");
    await expect(page).toHaveURL(/\/platform\/login$/);
    await expect(page.getByRole("heading", { name: "Platform yönetimine giriş" })).toBeVisible();
    for (const width of [320, 390, 1440]) await assertWidth(page, width);
    await page.getByLabel("Yönetici kimliği").fill(adminSubject);
    await page.getByLabel("Parola", { exact: true }).fill(password);
    await page.getByLabel("Doğrulama kodu").fill(incorrectCode());
    await page.getByRole("button", { name: "Güvenli giriş yap" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Giriş doğrulanamadı");
    expect(await sessionCount(admin.id)).toBe(0);
    await page.getByLabel("Yönetici kimliği").fill(adminSubject);
    await page.getByLabel("Parola", { exact: true }).fill(password);
    await page.getByLabel("Doğrulama kodu").fill(correctCode());
    await page.getByRole("button", { name: "Güvenli giriş yap" }).click();
    await expect(page.getByRole("heading", { name: "İşletme ve abonelik yönetimi" })).toBeVisible({ timeout: 90_000 });
    await expect(page).toHaveURL(/\/platform$/);
    expect(await sessionCount(admin.id)).toBe(1);
    expect((await page.context().cookies()).find(cookie => cookie.name === "akilli-platform-session-local")).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/platform" });
    for (const width of [320, 390, 1440]) {
      await assertWidth(page, width);
      await page.screenshot({ path: testInfo.outputPath(`platform-empty-${width}.png`), fullPage: false });
    }
  });

  await test.step("create, version and publish a package through actual forms", async () => {
    const area = page.locator("#plans");
    const newPlan = area.locator('form').filter({ has: page.getByRole("button", { name: "Taslak oluştur" }) });
    await newPlan.locator('[name="name"]').fill(planName);
    await newPlan.locator('[name="code"]').fill(planCode);
    await submitAndConfirm(newPlan, "Taslak oluştur");
    await expect.poll(() => count('SELECT count(*) FROM "SaasPlan" WHERE code=$1', [planCode])).toBe(1);
    const plan = await planByCode(planCode);
    expect(plan.enabled).toBe(false);
    const details = area.locator("details").filter({ has: page.getByText(planName, { exact: true }) });
    await openDetails(details);
    const priceForm = details.locator('form').filter({ has: page.getByRole("button", { name: "Fiyat sürümünü oluştur" }) });
    await priceForm.locator('[name="amount"]').fill("249,90");
    await priceForm.locator('[name="maxUsers"]').fill("5");
    await priceForm.locator('[name="maxProducts"]').fill("1000");
    await submitAndConfirm(priceForm, "Fiyat sürümünü oluştur");
    await expect.poll(() => count('SELECT count(*) FROM "SaasPlanPrice" WHERE "planId"=$1', [plan.id])).toBe(1);
    const price = await priceByPlan(plan.id);
    expect(price).toMatchObject({ amountMinor: 24990, currency: "TRY", interval: "MONTH", version: 1 });
    await openDetails(details);
    await details.getByRole("button", { name: "Paketi yayınla" }).click();
    await expect.poll(async () => (await planByCode(planCode)).enabled).toBe(true);
    await expect(details.locator("summary")).toContainText("Yayında");
  });

  let trialEnd: Date;
  await test.step("enroll a store from the platform dashboard", async () => {
    const plan = await planByCode(planCode);
    const price = await priceByPlan(plan.id);
    const details = page.locator("#tenants details").filter({ has: page.getByText(storeName, { exact: true }) });
    await openDetails(details);
    const enrollment = details.locator('form').filter({ has: page.getByRole("button", { name: "Deneme aboneliği oluştur" }) });
    await enrollment.locator('[name="priceId"]').selectOption(price.id);
    await enrollment.locator('[name="trialDays"]').fill("14");
    await submitAndConfirm(enrollment, "Deneme aboneliği oluştur");
    await expect.poll(() => count('SELECT count(*) FROM "SaasSubscription" WHERE "storeId"=$1', [store.id])).toBe(1);
    const subscription = await subscriptionByStore(store.id);
    trialEnd = subscription.accessUntil;
    expect(subscription).toMatchObject({ state: "TRIAL", priceId: price.id, graceUntil: null });
    await expect(details.locator("summary")).toContainText("Deneme");
  });

  await test.step("verify a manual bank payment and reverse it without deleting history", async () => {
    const details = page.locator("#tenants details").filter({ has: page.getByText(storeName, { exact: true }) });
    await openDetails(details);
    const payment = details.locator('form').filter({ has: page.getByRole("button", { name: "Doğrulanan ödemeyi işle" }) });
    await payment.locator('[name="amount"]').fill("249,90");
    await payment.locator('[name="bankReference"]').fill(reference);
    await payment.locator('[name="bankVerified"]').check();
    await submitAndConfirm(payment, "Doğrulanan ödemeyi işle");
    const subscription = await subscriptionByStore(store.id);
    await expect.poll(() => count('SELECT count(*) FROM "SaasPayment" WHERE "subscriptionId"=$1', [subscription.id])).toBe(1);
    const receipt = await row<Receipt>('SELECT * FROM "SaasPayment" WHERE "subscriptionId"=$1', [subscription.id]);
    expect(receipt.amountMinor).toBe(24990);
    expect(receipt.previousState).toBe("TRIAL");
    expect(receipt.previousAccessUntil).toEqual(trialEnd!);
    expect((await subscriptionByStore(store.id)).state).toBe("ACTIVE");
    await expect(details.locator("summary")).toContainText("Aktif");
    const paymentDetails = page.locator("#payments details").filter({ has: page.getByText(storeName, { exact: true }) });
    await openDetails(paymentDetails);
    await paymentDetails.locator('[name="reason"]').fill("Sentetik tarayıcı ters kayıt doğrulaması");
    await paymentDetails.getByRole("button", { name: "Ödeme kaydını tersle" }).click();
    await expect.poll(() => count('SELECT count(*) FROM "SaasPaymentReversal" WHERE "paymentId"=$1', [receipt.id])).toBe(1);
    expect(await count('SELECT count(*) FROM "SaasPayment" WHERE id=$1', [receipt.id])).toBe(1);
    expect(await subscriptionByStore(store.id)).toMatchObject({ state: "TRIAL", accessUntil: trialEnd!, graceUntil: null });
    await expect(paymentDetails.locator("summary")).toContainText("Terslendi");
    await openDetails(details);
    for (const width of [320, 390, 1440]) {
      await assertWidth(page, width);
      await page.screenshot({ path: testInfo.outputPath(`platform-filled-${width}.png`), fullPage: false });
    }
  });

  await test.step("operator tools show store diagnostics, filtered audit and safe session closure", async () => {
    await page.goto(`/platform?status=trial&q=${encodeURIComponent(storeName)}#tenants`);
    const matching=page.locator("#tenants details").filter({has:page.getByText(storeName,{exact:true})});
    await openDetails(matching);
    await matching.getByRole("link",{name:"İşletme detayları"}).click();
    await expect(page.getByRole("heading",{name:storeName,exact:true})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Personel durumu"})).toBeVisible();
    await expect(page.getByText("Tam erişim",{exact:true})).toBeVisible();
    for (const width of [320,390,1440]) await assertWidth(page,width);
    await page.goto(`/platform/billing?q=${encodeURIComponent(storeName)}&status=reversed`);
    await expect(page.getByRole("heading",{name:"Tahsilat merkezi"})).toBeVisible();
    await expect(page.locator("details").getByText("Terslendi",{exact:true})).toBeVisible();
    for (const width of [320,390,1440]) await assertWidth(page,width);
    await page.goto("/platform/audit?action=BANK_PAYMENT");
    await expect(page.getByRole("heading",{name:"Denetim merkezi"})).toBeVisible();
    await expect(page.getByRole("cell",{name:"BANK_PAYMENT",exact:false})).toHaveCount(1);
    for (const width of [320,390,1440]) await assertWidth(page,width);
    const extra=await row<{id:string}>('INSERT INTO "SaasPlatformSession" (id, "tokenHash", "adminId", "expiresAt") VALUES ($1,$2,$3,NOW()+interval \'10 minutes\') RETURNING id',[randomUUID(),randomBytes(32).toString("hex"),admin.id]);
    await page.goto("/platform/operations");
    await expect(page.getByRole("heading",{name:"Operasyon ve güvenlik"})).toBeVisible();
    await expect(page.getByText("Bu oturum",{exact:true})).toBeVisible();
    for (const width of [320,390,1440]) await assertWidth(page,width);
    await page.getByRole("checkbox",{name:/Bu tarayıcı dışındaki/}).check();
    await page.getByRole("button",{name:"Diğer oturumları kapat"}).click();
    await expect.poll(()=>count('SELECT count(*) FROM "SaasPlatformSession" WHERE id=$1',[extra.id])).toBe(0);
    expect(await sessionCount(admin.id)).toBe(1);
    expect(await count('SELECT count(*) FROM "SaasPlatformAudit" WHERE "actorId"=$1 AND action=$2',[admin.id,"PLATFORM_SESSIONS_REVOKED"])).toBe(1);
  });

  await test.step("logout revokes platform session and reopening dashboard denies access", async () => {
    const session = await row<{ id: string }>('SELECT id FROM "SaasPlatformSession" WHERE "adminId"=$1', [admin.id]);
    await page.getByRole("button", { name: "Oturumu kapat" }).click();
    await expect(page.getByRole("heading", { name: "Platform yönetimine giriş" })).toBeVisible();
    expect(await count('SELECT count(*) FROM "SaasPlatformSession" WHERE id=$1', [session.id])).toBe(0);
    for (const path of ["/platform", "/platform/operations", "/platform/audit", "/platform/billing", "/platform/analytics", "/platform/service", `/platform/stores/${store.id}`]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/platform\/login$/);
    }
    const actions = (await db.query<{ action: string }>('SELECT action FROM "SaasPlatformAudit" WHERE "actorId"=$1', [admin.id])).rows.map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(["PLATFORM_SESSION_STARTED", "PLAN_CREATE", "PRICE_CREATE", "PLAN_PUBLICATION", "TRIAL_ENROLL", "BANK_PAYMENT", "BANK_PAYMENT_REVERSE", "PLATFORM_SESSION_ENDED"]));
  });
});

test("free-first platform can prepare drafts but cannot enroll or charge", async ({page}, testInfo) => {
  test.skip(process.env.SAAS_BILLING_ENABLED === "true", "Free-mode fixture only");
  const suffix = randomBytes(5).toString("hex");
  const subject = "free-admin-" + suffix;
  const password = "Synthetic browser " + randomBytes(12).toString("hex") + "!";
  await row('INSERT INTO "SaasPlatformAdmin" (id, "identityIssuer", "identitySubject", active, "passwordHash", "totpSecretCiphertext", "updatedAt") VALUES ($1,$2,$3,true,$4,$5,NOW()) RETURNING id', [randomUUID(), PLATFORM_IDENTITY_ISSUER, subject, await hashAdminPassword(password), encryptTotpSecret(seed, subject, key)]);
  const storeName = "Ücretsiz işletme " + suffix;
  await row('INSERT INTO "Store" (id, name, "saasLegacyAccess", "updatedAt") VALUES ($1,$2,false,NOW()) RETURNING id', [randomUUID(), storeName]);
  await page.goto("/platform/login");
  await page.getByLabel("Yönetici kimliği").fill(subject);
  await page.getByLabel("Parola", {exact:true}).fill(password);
  await page.getByLabel("Doğrulama kodu").fill(correctCode());
  await page.getByRole("button", {name:"Güvenli giriş yap"}).click();
  await expect(page.getByRole("heading", {name:"İşletme ve abonelik yönetimi"})).toBeVisible({timeout:90_000});
  await expect(page.getByRole("main").getByRole("status")).toContainText("Ücretsiz kullanım etkin");
  const details = page.locator("#tenants details").filter({has:page.getByText(storeName,{exact:true})});
  await openDetails(details);
  await expect(details.getByText("Tam erişim",{exact:true})).toBeVisible();
  await expect(details.getByRole("button",{name:"Deneme aboneliği oluştur"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Doğrulanan ödemeyi işle"})).toHaveCount(0);
  const planCode = "FREE-DRAFT-" + suffix;
  const newPlan = page.locator("#plans form").filter({has:page.getByRole("button",{name:"Taslak oluştur"})});
  await newPlan.locator('[name="name"]').fill("Gelecekteki taslak " + suffix);
  await newPlan.locator('[name="code"]').fill(planCode);
  await submitAndConfirm(newPlan,"Taslak oluştur");
  await expect.poll(() => count('SELECT count(*) FROM "SaasPlan" WHERE code=$1',[planCode.toUpperCase()])).toBe(1);
  const draft = page.locator("#plans details").filter({has:page.getByText("Gelecekteki taslak " + suffix,{exact:true})});
  await openDetails(draft);
  await expect(draft.getByRole("button",{name:"Paketi yayınla"})).toBeDisabled();
  for (const width of [320,390,1440]) await assertWidth(page,width);
  await page.screenshot({path:testInfo.outputPath("platform-free-1440.png"),fullPage:false});
});

test("service desk: OWNER opens ticket, admin responds and publishes targeted announcement", async ({page,browser,baseURL}) => {
  test.skip(process.env.SAAS_SERVICE_DESK_ENABLED!=="true" || process.env.SAAS_BILLING_ENABLED==="true","Isolated free-mode service fixture only");
  const suffix=randomBytes(5).toString("hex"), subject="service-admin-"+suffix, password="Synthetic Service "+randomBytes(12).toString("hex")+"!";
  const storeId=randomUUID(), ownerEmail=randomUUID()+"@integration.invalid", ownerPassword=randomUUID()+"Aa1!";
  await row('INSERT INTO "SaasPlatformAdmin" (id,"identityIssuer","identitySubject",active,"passwordHash","totpSecretCiphertext","updatedAt") VALUES ($1,$2,$3,true,$4,$5,NOW()) RETURNING id',[randomUUID(),PLATFORM_IDENTITY_ISSUER,subject,await hashAdminPassword(password),encryptTotpSecret(seed,subject,key)]);
  await row('INSERT INTO "Store" (id,name,"updatedAt") VALUES ($1,$2,NOW()) RETURNING id',[storeId,"Service store "+suffix]);
  await row('INSERT INTO "User" (id,name,email,"passwordHash",role,active,"emailVerified","authVersion","storeId","updatedAt") VALUES ($1,$2,$3,$4,\'OWNER\',true,true,0,$5,NOW()) RETURNING id',[randomUUID(),"Fixture Owner",ownerEmail,await hash(ownerPassword,10),storeId]);
  const customerContext=await browser.newContext({serviceWorkers:"block",baseURL}), customer=await customerContext.newPage();
  try {
    await customer.goto("/login");
    await customer.getByLabel("E-posta adresi").fill(ownerEmail);
    await customer.getByLabel("Parola").fill(ownerPassword);
    await customer.locator('button[type="submit"]').click();
    await expect(customer).not.toHaveURL(/\/login(?:\?.*)?$/);
    await customer.goto("/support");
    const ticketSubject="Ticket "+suffix;
    await customer.getByLabel("Konu",{exact:true}).fill(ticketSubject);
    await customer.getByLabel("Açıklama",{exact:true}).fill("Synthetic support request");
    await customer.getByRole("button",{name:"Talebi gönder"}).click();
    await expect.poll(()=>count('SELECT count(*) FROM "SaasSupportTicket" WHERE "storeId"=$1 AND subject=$2',[storeId,ticketSubject])).toBe(1);
    const ticket=await row<{id:string}>('SELECT id FROM "SaasSupportTicket" WHERE "storeId"=$1 AND subject=$2',[storeId,ticketSubject]);
    await page.goto("/platform/login");
    await page.getByLabel("Yönetici kimliği").fill(subject);
    await page.getByLabel("Parola",{exact:true}).fill(password);
    await page.getByLabel("Doğrulama kodu").fill(correctCode());
    await page.getByRole("button",{name:"Güvenli giriş yap"}).click();
    await expect(page.getByRole("heading",{name:"İşletme ve abonelik yönetimi"})).toBeVisible({timeout:90000});
    await page.goto("/platform/analytics?days=7&filter=catalog");
    await expect(page.getByRole("heading",{name:"Büyüme ve aktivasyon"})).toBeVisible();
    await expect(page.getByText("Service store "+suffix,{exact:true})).toBeVisible();
    await assertWidth(page,320);
    await page.goto("/platform/service?ticket="+ticket.id);
    await expect(page.getByRole("heading",{name:ticketSubject})).toBeVisible();
    await page.getByLabel("Yanıt",{exact:true}).fill("Synthetic admin response");
    await page.getByRole("button",{name:"Yanıt gönder"}).click();
    await expect.poll(()=>count('SELECT count(*) FROM "SaasSupportMessage" WHERE "ticketId"=$1 AND "adminId" IS NOT NULL',[ticket.id])).toBe(1);
    const announcement="Notice "+suffix;
    await page.getByLabel("Başlık",{exact:true}).fill(announcement);
    await page.getByLabel("Duyuru hedefi",{exact:true}).selectOption(storeId);
    await page.getByLabel("Duyuru",{exact:true}).fill("Synthetic notice body");
    await page.getByRole("button",{name:"Taslak oluştur"}).click();
    await expect.poll(()=>count('SELECT count(*) FROM "SaasAnnouncement" WHERE title=$1',[announcement])).toBe(1);
    const draft=page.locator("details").filter({hasText:announcement});
    await openDetails(draft);
    await draft.getByRole("checkbox").check();
    await draft.getByRole("button",{name:"Yayınla"}).click();
    await expect.poll(()=>count('SELECT count(*) FROM "SaasAnnouncement" WHERE title=$1 AND "publishedAt" IS NOT NULL',[announcement])).toBe(1);
    for(const width of [320,390,1440])await assertWidth(page,width);
    await customer.goto("/support?ticket="+ticket.id);
    await expect(customer.getByText("Synthetic admin response",{exact:true})).toBeVisible();
    await expect(customer.getByText("Synthetic notice body",{exact:true})).toBeVisible();
    for(const width of [320,390,1440])await assertWidth(customer,width);
  } finally {await customerContext.close();}
});

test("signed-out contact paths when automatic email is unavailable", async ({ page }) => {
  test.skip(process.env.SAAS_BILLING_ENABLED === "true", "Free-mode public onboarding fixture only");
  let posts = 0;
  page.on("request", request => { if (request.method() === "POST") posts++; });
  await page.goto("/tanitim");
  await expect(page.getByRole("link", { name: "Davetle ücretsiz başla" })).toHaveAttribute("href", "/register");
  await page.getByRole("link", { name: "Davetle ücretsiz başla" }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole("link", { name: "İşletme daveti iste", exact: true })).toHaveAttribute("href", /^mailto:support-fixture@example\.invalid\?subject=/);
  await expect(page.getByRole("link", { name: "Mevcut hesabım için doğrulama bağlantısı iste" })).toHaveAttribute("href", /^mailto:support-fixture@example\.invalid\?subject=/);
  await expect(page.getByRole("button", { name: "Hesap oluştur", exact: true })).toHaveCount(0);
  for (const width of [320, 390, 1440]) await assertWidth(page, width);
  await page.goto("/verify-email/resend");
  await expect(page.getByRole("link", { name: "Mevcut hesabım için doğrulama bağlantısı iste" })).toHaveAttribute("href", /^mailto:support-fixture@example\.invalid\?subject=/);
  await expect(page.getByRole("button", { name: "Bağlantı iste" })).toHaveCount(0);
  await page.goto("/forgot-password");
  await expect(page.getByRole("button", { name: "Sıfırlama bağlantısı gönder" })).toHaveCount(0);
  await page.getByRole("link", { name: "Hesap yardımı" }).click();
  await expect(page).toHaveURL(/\/yardim$/);
  await expect(page.getByText("Otomatik e-posta hizmeti geçici olarak kapalı.", { exact: true })).toBeVisible();
  expect(posts).toBe(0);
});

test("manual invitation without email provider: MFA admin issues, recipient activates and signs in", async ({ page, browser, baseURL }) => {
  test.skip(process.env.SAAS_BILLING_ENABLED === "true", "Free-mode invitation fixture only");
  const suffix = randomBytes(6).toString("hex");
  const subject = "invite-admin-" + suffix, adminPassword = "Synthetic Invite " + randomBytes(12).toString("hex") + "!";
  const customerEmail = suffix + "@invite.invalid", customerPassword = "Synthetic-" + randomUUID();
  const storeName = "Invite Store " + suffix;
  await row('INSERT INTO "SaasPlatformAdmin" (id,"identityIssuer","identitySubject",active,"passwordHash","totpSecretCiphertext","updatedAt") VALUES ($1,$2,$3,true,$4,$5,NOW()) RETURNING id',
    [randomUUID(),PLATFORM_IDENTITY_ISSUER,subject,await hashAdminPassword(adminPassword),encryptTotpSecret(seed,subject,key)]);
  await page.goto("/platform/invitations");
  await expect(page).toHaveURL(/\/platform\/login$/);
  await page.getByLabel("Yönetici kimliği").fill(subject);
  await page.getByLabel("Parola", { exact: true }).fill(adminPassword);
  await page.getByLabel("Doğrulama kodu").fill(correctCode());
  await page.getByRole("button", { name: "Güvenli giriş yap" }).click();
  await expect(page.getByRole("heading", { name: "İşletme ve abonelik yönetimi" })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("link", { name: "İşletme davetleri" }).click();
  await expect(page.getByRole("heading", { name: "İşletme davetleri" })).toBeVisible();
  for (const width of [320, 390, 1440]) await assertWidth(page, width);
  const form = page.getByTestId("new-owner-invitation");
  await form.getByLabel("İşletme adı", { exact: true }).fill(storeName);
  await form.getByLabel("İşletme sahibinin adı", { exact: true }).fill("Synthetic Owner");
  await form.getByLabel("E-posta adresi", { exact: true }).fill(customerEmail);
  await form.getByRole("checkbox").check();
  await form.getByRole("button", { name: "Davet oluştur" }).click();
  const linkField = form.getByLabel("Tek kullanımlık bağlantı (24 saat)");
  await expect(linkField).toBeVisible();
  const link = await linkField.inputValue();
  const owner = await row<{ id: string; storeId: string; active: boolean; emailVerified: boolean }>('SELECT id,"storeId",active,"emailVerified" FROM "User" WHERE email=$1',[customerEmail]);
  expect(owner).toMatchObject({active:false,emailVerified:false});
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
  const customer = await context.newPage();
  try {
    await customer.goto(link);
    await expect(customer).toHaveURL(/\/davet$/);
    await expect(customer.getByRole("heading", { name: "İşletme davetini etkinleştir" })).toBeVisible();
    await assertWidth(customer, 320);
    const activation = customer.getByTestId("activate-owner-invitation");
    await activation.getByLabel("E-posta adresi").fill(customerEmail);
    await activation.getByLabel("Yeni parola", { exact: true }).fill(customerPassword);
    await activation.getByLabel("Parolayı tekrar girin", { exact: true }).fill(customerPassword);
    await activation.getByRole("button", {name:"Hesabımı etkinleştir"}).click();
    await expect(customer.getByRole("heading", {name:"İşletmeniz hazır"})).toBeVisible();
    expect(await row('SELECT active,"emailVerified","authVersion" FROM "User" WHERE id=$1',[owner.id])).toMatchObject({active:true,emailVerified:true,authVersion:1});
    expect(await count('SELECT count(*) FROM "EmailVerificationToken" WHERE "userId"=$1',[owner.id])).toBe(0);
    expect(await count('SELECT count(*) FROM "SaasSubscription" WHERE "storeId"=$1',[owner.storeId])).toBe(0);
    await customer.getByRole("link", {name:"Giriş yap",exact:true}).click();
    await customer.getByLabel("E-posta adresi").fill(customerEmail);
    await customer.getByLabel("Parola").fill(customerPassword);
    await customer.locator('button[type="submit"]').click();
    await expect(customer.getByRole("heading", {name:"Gösterge paneli"})).toBeVisible({timeout:90_000});
    await expect(customer.locator('main[data-ui-page="dashboard"]').getByText(storeName,{exact:false})).toBeVisible();
    await customer.goto("/platform/invitations");
    await expect(customer).toHaveURL(/\/platform\/login$/);
  } finally { await context.close(); }
});

test("assisted delivery preserves prior registration and original owner password", async ({ page, browser, baseURL }) => {
  test.skip(process.env.SAAS_BILLING_ENABLED === "true", "Free-mode invitation fixture only");
  const suffix = randomBytes(6).toString("hex"), subject = "assist-admin-" + suffix;
  const adminPassword = "Synthetic Assist " + randomBytes(12).toString("hex") + "!";
  const customerEmail = suffix + "@assist.invalid", customerPassword = "Synthetic-" + randomUUID(), storeId = randomUUID();
  await row('INSERT INTO "SaasPlatformAdmin" (id,"identityIssuer","identitySubject",active,"passwordHash","totpSecretCiphertext","updatedAt") VALUES ($1,$2,$3,true,$4,$5,NOW()) RETURNING id',
    [randomUUID(),PLATFORM_IDENTITY_ISSUER,subject,await hashAdminPassword(adminPassword),encryptTotpSecret(seed,subject,key)]);
  await row('INSERT INTO "Store" (id,name,"updatedAt") VALUES ($1,$2,NOW()) RETURNING id',[storeId,"Assisted store " + suffix]);
  const owner = await row<{id:string}>('INSERT INTO "User" (id,name,email,"passwordHash",role,active,"emailVerified","authVersion","storeId","updatedAt") VALUES ($1,$2,$3,$4,\'OWNER\',true,false,0,$5,NOW()) RETURNING id',[randomUUID(),"Synthetic Owner",customerEmail,await hash(customerPassword,10),storeId]);
  await page.goto("/platform/login");
  await page.getByLabel("Yönetici kimliği").fill(subject);
  await page.getByLabel("Parola",{exact:true}).fill(adminPassword);
  await page.getByLabel("Doğrulama kodu").fill(correctCode());
  await page.getByRole("button",{name:"Güvenli giriş yap"}).click();
  await expect(page.getByRole("heading",{name:"İşletme ve abonelik yönetimi"})).toBeVisible({timeout:90000});
  await page.goto("/platform/invitations");
  const form = page.getByTestId("assisted-owner-verification");
  await form.getByLabel("Kayıtta kullanılan e-posta").fill(customerEmail);
  await form.getByRole("checkbox").check();
  await form.getByRole("button",{name:"Doğrulama bağlantısı oluştur"}).click();
  const link = form.getByLabel("Tek kullanımlık bağlantı (24 saat)");
  await expect(link).toBeVisible();
  expect(await row('SELECT "emailVerified","authVersion","storeId" FROM "User" WHERE id=$1',[owner.id])).toMatchObject({emailVerified:false,authVersion:0,storeId});
  const context = await browser.newContext({baseURL,serviceWorkers:"block"}), customer = await context.newPage();
  try {
    await customer.goto(await link.inputValue());
    await expect(customer).toHaveURL(/\/verify-email$/);
    await customer.getByLabel("Parola",{exact:true}).fill("Wrong-password-123");
    await customer.getByRole("button",{name:"E-postayı doğrula"}).click();
    await expect(customer.getByRole("main").getByRole("alert")).toContainText("Bağlantı geçersiz");
    await customer.getByLabel("Parola",{exact:true}).fill(customerPassword);
    await customer.getByRole("button",{name:"E-postayı doğrula"}).click();
    await expect(customer.getByRole("link",{name:"Giriş yap",exact:true})).toBeVisible();
    expect(await row('SELECT "emailVerified","authVersion","storeId" FROM "User" WHERE id=$1',[owner.id])).toMatchObject({emailVerified:true,authVersion:1,storeId});
    expect(await count('SELECT count(*) FROM "User" WHERE email=$1',[customerEmail])).toBe(1);
  } finally { await context.close(); }
});
