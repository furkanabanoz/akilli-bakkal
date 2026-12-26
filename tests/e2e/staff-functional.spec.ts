import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("staff creation, role/status updates, scope and session revocation", async ({ browser, page, baseURL }) => {
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const foreignUserId = randomUUID();
  const cashierId = randomUUID();
  const managerId = randomUUID();
  const ownerEmail = `${ownerId}@integration.invalid`;
  const cashierEmail = `${cashierId}@integration.invalid`;
  const managerEmail = `${managerId}@integration.invalid`;
  const foreignEmail = `${foreignUserId}@foreign.invalid`;
  const ownerPassword = `${randomUUID()}Aa1!`;
  const cashierPassword = `${randomUUID()}Aa1!`;
  const managerPassword = `${randomUUID()}Aa1!`;
  const managerPasswordHash = await hash(`${randomUUID()}Aa1!`, 10);
  const cashierName = "Cashier Functional";
  const managerName = "Manager Functional";

  const ownerMain = () => page.locator('main[data-ui-page="admin"]');
  const alert = () => ownerMain().locator('[role="alert"]');
  const status = () => ownerMain().locator('[role="status"]');
  const createDetails = () => ownerMain().locator("details").filter({
    has: page.locator('input[name="name"]'),
  });
  const staffForm = (name: string) => ownerMain().locator("form").filter({ hasText: name });

  const expectUrl = async (pathname: string, params: Record<string, string>) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return {
        pathname: url.pathname,
        params: Object.fromEntries([...url.searchParams.entries()].filter(([, value]) => value !== "")),
      };
    }).toEqual({ pathname, params });
  };

  const signIn = async (targetPage: typeof page, email: string, password: string) => {
    await targetPage.goto("/login");
    await targetPage.getByLabel("E-posta adresi").fill(email);
    await targetPage.getByLabel("Parola").fill(password);
    await targetPage.locator('button[type="submit"]').click();
    await expect(targetPage).toHaveURL(/\/$/);
  };

  const openCreateForm = async () => {
    const details = createDetails();
    if (await details.getAttribute("open") === null) await details.locator("summary").click();
    return details.locator("form");
  };

  const createStaff = async (name: string, email: string, password: string, role: "CASHIER" | "MANAGER") => {
    const form = await openCreateForm();
    await form.locator('input[name="name"]').fill(name);
    await form.locator('input[name="email"]').fill(email);
    await form.locator('input[name="password"]').fill(password);
    await form.locator('select[name="role"]').selectOption(role);
    await form.getByRole("button").click();
    await expectUrl("/staff", { created: "1" });
  };

  const updateStaff = async (name: string, role: "CASHIER" | "MANAGER", active: boolean) => {
    const form = staffForm(name);
    await form.locator('select[name="role"]').selectOption(role);
    const checkbox = form.locator('input[name="active"]');
    if (active) await checkbox.check();
    else await checkbox.uncheck();
    await form.getByRole("button").click();
    await expectUrl("/staff", { updated: "1" });
  };

  await db.connect();
  let cashierContext: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  let managerContext: Awaited<ReturnType<typeof browser.newContext>> | undefined;
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW()), ($3, $4, NOW())',
      [storeId, "Staff E2E store", foreignStoreId, "Foreign staff store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW()), ($6, $7, $8, $9, \'MANAGER\', TRUE, TRUE, 0, $10, NOW())',
      [ownerId, "Staff E2E owner", ownerEmail, await hash(ownerPassword, 10), storeId,
        foreignUserId, "Foreign manager", foreignEmail, managerPasswordHash, foreignStoreId],
    );

    await signIn(page, ownerEmail, ownerPassword);
    await page.goto("/staff");
    await expect(ownerMain().getByRole("heading", { name: "Personel", exact: true })).toBeVisible();
    await expect(ownerMain().getByText(foreignEmail)).toHaveCount(0);
    await expect(ownerMain().getByText(/Hen.*personel hesab/)).toBeVisible();

    const invalidCreate = await openCreateForm();
    await invalidCreate.locator('input[name="name"]').fill("Invalid Password");
    await invalidCreate.locator('input[name="email"]').fill("invalid-password@integration.invalid");
    await invalidCreate.locator('input[name="password"]').evaluate((input) => input.removeAttribute("minlength"));
    await invalidCreate.locator('input[name="password"]').fill("short");
    await invalidCreate.locator('select[name="role"]').selectOption("CASHIER");
    await invalidCreate.getByRole("button").click();
    await expectUrl("/staff", { error: "validation" });
    await expect(alert()).toHaveCount(1);
    expect((await db.query('SELECT count(*)::int AS count FROM "User" WHERE email = $1', ["invalid-password@integration.invalid"])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto("/staff");
    await createStaff(cashierName, cashierEmail, cashierPassword, "CASHIER");
    expect((await db.query(
      'SELECT id, name, email, role, active, "authVersion", "storeId" FROM "User" WHERE id = $1',
      [cashierId],
    )).rows).toEqual([]);
    const cashier = (await db.query(
      'SELECT id, name, email, role, active, "authVersion", "storeId" FROM "User" WHERE email = $1',
      [cashierEmail],
    )).rows[0];
    expect(cashier).toMatchObject({ name: cashierName, email: cashierEmail, role: "CASHIER", active: true, authVersion: 0, storeId });

    await page.goto("/staff");
    const duplicateCreate = await openCreateForm();
    await duplicateCreate.locator('input[name="name"]').fill("Duplicate Email");
    await duplicateCreate.locator('input[name="email"]').fill(cashierEmail);
    await duplicateCreate.locator('input[name="password"]').fill(`${randomUUID()}Aa1!`);
    await duplicateCreate.locator('select[name="role"]').selectOption("MANAGER");
    await duplicateCreate.getByRole("button").click();
    await expectUrl("/staff", { error: "email" });
    await expect(alert()).toHaveCount(1);
    expect((await db.query('SELECT count(*)::int AS count FROM "User" WHERE email = $1', [cashierEmail])).rows)
      .toEqual([{ count: 1 }]);

    await page.goto("/staff");
    await createStaff(managerName, managerEmail, managerPassword, "MANAGER");
    const manager = (await db.query('SELECT id FROM "User" WHERE email=$1', [managerEmail])).rows[0];
    expect((await db.query('SELECT role, active, "authVersion", "storeId" FROM "User" WHERE email = $1', [managerEmail])).rows)
      .toEqual([{ role: "MANAGER", active: true, authVersion: 0, storeId }]);
    await expect(ownerMain().getByText(foreignEmail)).toHaveCount(0);

    managerContext = await browser.newContext({ baseURL });
    const managerPage = await managerContext.newPage();
    await signIn(managerPage, managerEmail, managerPassword);
    await managerPage.goto("/staff");
    await expect(managerPage).toHaveURL(new URL("/", baseURL).toString());
    await managerPage.goto("/smart-assistant");
    await expect(managerPage).toHaveURL(/\/smart-assistant$/);
    expect((await managerContext.request.get("/api/purchases/products/search?q=xx")).status()).toBe(200);

    cashierContext = await browser.newContext({ baseURL });
    const cashierPage = await cashierContext.newPage();
    await signIn(cashierPage, cashierEmail, cashierPassword);
    await expect(cashierPage).toHaveURL(/\/$/);

    await page.goto("/staff");
    await updateStaff(cashierName, "MANAGER", false);
    const revoked = (await db.query(
      'SELECT role, active, "authVersion", "storeId" FROM "User" WHERE email = $1',
      [cashierEmail],
    )).rows[0];
    expect(revoked).toEqual({ role: "MANAGER", active: false, authVersion: 1, storeId });
    await cashierPage.goto("/");
    await expect(cashierPage).toHaveURL(/\/login$/);

    await page.goto("/staff");
    await updateStaff(cashierName, "CASHIER", true);
    expect((await db.query('SELECT role, active, "authVersion" FROM "User" WHERE email = $1', [cashierEmail])).rows)
      .toEqual([{ role: "CASHIER", active: true, authVersion: 2 }]);
    await expect(status()).toHaveCount(1);
    await signIn(cashierPage, cashierEmail, cashierPassword);
    expect((await cashierContext.request.get("/api/offline/catalog")).status()).toBe(200);
    expect((await cashierContext.request.get("/api/purchases/products/search?q=xx")).status()).toBe(401);

    await page.goto("/staff");
    const forgedOwnerForm = staffForm(cashierName);
    await forgedOwnerForm.locator('input[name="staffId"]').evaluate((input, id) => {
      (input as HTMLInputElement).value = String(id);
    }, ownerId);
    await forgedOwnerForm.locator('select[name="role"]').selectOption("MANAGER");
    await forgedOwnerForm.locator('input[name="active"]').check();
    await forgedOwnerForm.getByRole("button").click();
    await expectUrl("/staff", { error: "staff" });
    expect((await db.query('SELECT role, active, "authVersion" FROM "User" WHERE id = $1', [ownerId])).rows)
      .toEqual([{ role: "OWNER", active: true, authVersion: 0 }]);

    await page.goto("/staff");
    const forgedForeignForm = staffForm(cashierName);
    await forgedForeignForm.locator('input[name="staffId"]').evaluate((input, id) => {
      (input as HTMLInputElement).value = String(id);
    }, foreignUserId);
    await forgedForeignForm.locator('select[name="role"]').selectOption("MANAGER");
    await forgedForeignForm.locator('input[name="active"]').check();
    await forgedForeignForm.getByRole("button").click();
    await expectUrl("/staff", { error: "staff" });
    expect((await db.query('SELECT role, active, "authVersion", "storeId" FROM "User" WHERE id = $1', [foreignUserId])).rows)
      .toEqual([{ role: "MANAGER", active: true, authVersion: 0, storeId: foreignStoreId }]);
    await expect(ownerMain().getByText(foreignEmail)).toHaveCount(0);

    expect((await db.query(
      'SELECT action, "targetUserId", details FROM "AuditEvent" WHERE "storeId" = $1 AND action LIKE \'STAFF_%\' ORDER BY "createdAt", id',
      [storeId],
    )).rows).toEqual([
      { action: "STAFF_CREATED", targetUserId: cashier.id, details: "role=CASHIER" },
      { action: "STAFF_CREATED", targetUserId: manager.id, details: "role=MANAGER" },
      { action: "STAFF_UPDATED", targetUserId: cashier.id, details: "role=CASHIER->MANAGER;active=true->false" },
      { action: "STAFF_UPDATED", targetUserId: cashier.id, details: "role=MANAGER->CASHIER;active=false->true" },
    ]);
  } finally {
    await managerContext?.close();
    await cashierContext?.close();
    await db.end();
  }
});
