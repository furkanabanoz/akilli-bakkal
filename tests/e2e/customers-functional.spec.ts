import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("customer directory and account controls validate, persist terms and remain scoped", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const managerId = randomUUID();
  const cashierId = randomUUID();
  const foreignOwnerId = randomUUID();
  const primaryCustomerId = randomUUID();
  const secondCustomerId = randomUUID();
  const foreignCustomerId = randomUUID();
  const ownerEmail = `${ownerId}@integration.invalid`;
  const managerEmail = `${managerId}@integration.invalid`;
  const cashierEmail = `${cashierId}@integration.invalid`;
  const foreignOwnerEmail = `${foreignOwnerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const primaryName = "Customer Alpha";
  const secondName = "Customer Beta";
  const foreignName = "Foreign Secret Customer";
  const main = () => page.locator('main[data-ui-page="business"]');
  const listRows = () => main().locator("table tbody tr");
  const login = async (email: string) => {
    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
  };
  const customerRows = async () => (await db.query(
    'SELECT id, name, phone, email, "storeId", balance::text, "creditLimit"::text, "creditPolicy", "paymentTermDays", "creditNote", "customerGroup" FROM "Customer" WHERE "storeId" = $1 ORDER BY name, id',
    [storeId],
  )).rows;

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW()), ($3, $4, NOW())',
      [storeId, "Customer E2E store", foreignStoreId, "Foreign customer store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW()), ($6, $7, $8, $4, \'MANAGER\', TRUE, TRUE, 0, $5, NOW()), ($9, $10, $11, $4, \'CASHIER\', TRUE, TRUE, 0, $5, NOW()), ($12, $13, $14, $4, \'OWNER\', TRUE, TRUE, 0, $15, NOW())',
      [ownerId, "Customer owner", ownerEmail, await hash(password, 10), storeId, managerId, "Customer manager", managerEmail, cashierId, "Customer cashier", cashierEmail, foreignOwnerId, "Foreign customer owner", foreignOwnerEmail, foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Customer" (id, "storeId", name, phone, email, balance, "creditLimit", "creditPolicy", "paymentTermDays", "creditNote", "customerGroup", "updatedAt") VALUES ($1, $2, $3, $4, $5, 42.50, 100.00, \'BLOCK\', 30, $6, $7, NOW()), ($8, $2, $9, $10, $11, 0.00, NULL, \'BLOCK\', NULL, NULL, NULL, NOW()), ($12, $13, $14, $15, $16, 9.99, 50.00, \'WARN\', 15, NULL, NULL, NOW())',
      [primaryCustomerId, storeId, primaryName, "05551234567", "alpha@example.com", "Initial credit note", "Retail", secondCustomerId, secondName, "02125550000", "beta@example.com", foreignCustomerId, foreignStoreId, foreignName, "05559876543", "foreign@example.com"],
    );

    await login(ownerEmail);
    await page.goto("/customers");
    await expect(main().getByRole("heading", { name: /M.*teri hesaplar/i })).toBeVisible();
    await expect(main().getByText("2 müşteri", { exact: true })).toBeVisible();
    await expect(main().getByText(foreignName, { exact: true })).toHaveCount(0);
    await expect(listRows()).toHaveCount(2);
    const primaryRow = listRows().filter({ has: page.locator(`a[href="/customers/${primaryCustomerId}"]`) });
    await expect(primaryRow).toContainText(primaryName);
    await expect(primaryRow).toContainText("42,50");
    await expect(primaryRow).toContainText("Aktif");
    const directoryAnchor = main().locator('a[href="#customer-directory"]');
    await expect(directoryAnchor).toHaveAttribute("href", "#customer-directory");
    await directoryAnchor.click();
    await expect.poll(() => new URL(page.url()).hash).toBe("#customer-directory");
    await primaryRow.locator(`a[href="/customers/${primaryCustomerId}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/customers/${primaryCustomerId}$`));
    await page.goto("/customers");

    const search = main().locator('input[name="q"]');
    await search.fill("05551234567");
    await main().locator('form[role="search"] button').click();
    await expect(page).toHaveURL(/\/customers\?q=05551234567$/);
    await expect(listRows()).toHaveCount(1);
    await expect(listRows()).toContainText(primaryName);
    await expect(listRows()).not.toContainText(secondName);
    await main().getByRole("link", { name: "Temizle" }).click();
    await expect(page).toHaveURL(/\/customers$/);
    await search.fill("beta@example.com");
    await main().locator('form[role="search"] button').click();
    await expect(page).toHaveURL(/\/customers\?q=beta%40example.com$/);
    await expect(listRows()).toHaveCount(1);
    await expect(listRows()).toContainText(secondName);
    await main().getByRole("link", { name: "Temizle" }).click();
    await search.fill("does-not-exist");
    await main().locator('form[role="search"] button').click();
    await expect(page).toHaveURL(/\/customers\?q=does-not-exist$/);
    await expect(listRows()).toHaveCount(0);
    await expect(main().getByText("Müşteri bulunamadı.", { exact: true })).toBeVisible();
    await main().getByRole("link", { name: "Temizle" }).click();
    await expect(page).toHaveURL(/\/customers$/);
    await expect(listRows()).toHaveCount(2);

    const addForm = main().locator("details").first().locator("form");
    await main().locator("details").first().locator("summary").click();
    await addForm.locator('input[name="name"]').fill("Created Customer");
    await addForm.locator('input[name="phone"]').fill("+905551112233");
    await addForm.locator('input[name="email"]').fill("Created@Example.com");
    await addForm.getByRole("button").click();
    await expect(page).toHaveURL(/\/customers\/[^/]+\?created=1$/);
    const createdCustomerId = new URL(page.url()).pathname.split("/").at(-1);
    expect(createdCustomerId).toBeTruthy();
    expect((await db.query('SELECT id, name, phone, email, "storeId", balance::text FROM "Customer" WHERE id = $1', [createdCustomerId])).rows)
      .toEqual([{ id: createdCustomerId, name: "Created Customer", phone: "+905551112233", email: "created@example.com", storeId, balance: "0.00" }]);

    await page.goto("/customers");
    const duplicateForm = main().locator("details").first().locator("form");
    await main().locator("details").first().locator("summary").click();
    await duplicateForm.locator('input[name="name"]').fill("Created Customer Duplicate");
    await duplicateForm.locator('input[name="phone"]').fill("+905551112233");
    await duplicateForm.locator('input[name="email"]').fill("CREATED@example.com");
    await duplicateForm.getByRole("button").click();
    await expect(page).toHaveURL(/\/customers\/[^/]+\?created=1$/);
    expect((await db.query('SELECT name, phone, email, "storeId" FROM "Customer" WHERE "storeId" = $1 AND email = $2 ORDER BY name', [storeId, "created@example.com"])).rows)
      .toEqual([
        { name: "Created Customer", phone: "+905551112233", email: "created@example.com", storeId },
        { name: "Created Customer Duplicate", phone: "+905551112233", email: "created@example.com", storeId },
      ]);

    await page.goto("/customers");
    const invalidCreate = main().locator("details").first().locator("form");
    await main().locator("details").first().locator("summary").click();
    await invalidCreate.locator('input[name="name"]').evaluate(input => input.removeAttribute("minlength"));
    await invalidCreate.locator('input[name="name"]').fill("A");
    await invalidCreate.locator('input[name="phone"]').fill("12");
    await invalidCreate.locator('input[name="email"]').fill("invalid@example.com");
    await invalidCreate.getByRole("button").click();
    await expect(page).toHaveURL(/\/customers\?error=validation$/);
    await expect(main().getByRole("alert")).toHaveCount(1);
    expect((await db.query('SELECT count(*)::int AS count FROM "Customer" WHERE "storeId" = $1 AND name = $2', [storeId, "A"])).rows)
      .toEqual([{ count: 0 }]);

    await page.goto(`/customers/${primaryCustomerId}`);
    await expect(main().getByRole("heading", { name: primaryName, exact: true })).toBeVisible();
    await expect(main().getByRole("region", { name: "Cari bakiye" })).toContainText("42,50");
    await expect(main().locator('a[href="/customers"]')).toHaveCount(1);
    await expect(main().locator(`form[action="/customers/${primaryCustomerId}/statement"]`)).toHaveCount(1);
    await expect(main().locator(`a[href="tel:05551234567"]`)).toHaveCount(1);
    await expect(main().locator(`a[href="mailto:alpha@example.com"]`)).toHaveCount(1);

    const editForm = main().locator('form:has(input[name="customerId"]):has(input[name="name"])');
    await editForm.locator('input[name="name"]').fill("Customer Alpha Updated");
    await editForm.locator('input[name="phone"]').fill("05550001111");
    await editForm.locator('input[name="email"]').fill("UPDATED@EXAMPLE.COM");
    await editForm.getByRole("button", { name: /Bilgileri g.*ncelle/i }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("updated")).toBe("1");
    expect((await db.query('SELECT name, phone, email, "storeId", balance::text FROM "Customer" WHERE id = $1', [primaryCustomerId])).rows)
      .toEqual([{ name: "Customer Alpha Updated", phone: "05550001111", email: "updated@example.com", storeId, balance: "42.50" }]);

    await page.goto(`/customers/${primaryCustomerId}`);
    const invalidEdit = main().locator('form:has(input[name="customerId"]):has(input[name="name"])');
    await invalidEdit.locator('input[name="name"]').evaluate(input => input.removeAttribute("minlength"));
    await invalidEdit.locator('input[name="name"]').fill("A");
    await invalidEdit.locator('input[name="phone"]').fill("12");
    await invalidEdit.locator('input[name="email"]').fill("bad@example.com");
    await invalidEdit.getByRole("button", { name: /Bilgileri g.*ncelle/i }).click();
    await expect(page).toHaveURL(/\/customers\?error=validation$/);
    expect((await db.query('SELECT name, phone, email FROM "Customer" WHERE id = $1', [primaryCustomerId])).rows)
      .toEqual([{ name: "Customer Alpha Updated", phone: "05550001111", email: "updated@example.com" }]);

    await page.goto(`/customers/${primaryCustomerId}`);
    const tamperedEdit = main().locator('form:has(input[name="customerId"]):has(input[name="name"])');
    await expect(tamperedEdit).toHaveAttribute("data-hydrated", "true");
    await tamperedEdit.locator('input[name="customerId"]').evaluate((input, id) => {
      (input as HTMLInputElement).value = String(id);
    }, foreignCustomerId);
    await tamperedEdit.locator('input[name="name"]').fill("Foreign takeover attempt");
    await tamperedEdit.locator('input[name="phone"]').fill("05550009999");
    await tamperedEdit.locator('input[name="email"]').fill("tampered@example.com");
    await expect(tamperedEdit.locator('input[name="customerId"]')).toHaveValue(foreignCustomerId);
    await tamperedEdit.getByRole("button", { name: /Bilgileri g.*ncelle/i }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("error")).toBe("notfound");
    expect((await db.query(
      'SELECT id, name, phone, email, "storeId" FROM "Customer" WHERE id IN ($1, $2) ORDER BY id',
      [primaryCustomerId, foreignCustomerId],
    )).rows).toEqual([
      { id: foreignCustomerId, name: foreignName, phone: "05559876543", email: "foreign@example.com", storeId: foreignStoreId },
      { id: primaryCustomerId, name: "Customer Alpha Updated", phone: "05550001111", email: "updated@example.com", storeId },
    ].sort((left, right) => left.id.localeCompare(right.id)));

    await page.goto(`/customers/${primaryCustomerId}`);
    const terms = main().locator('details:has(select[name="creditPolicy"])');
    await terms.locator("summary").click();
    await terms.locator('input[name="creditLimit"]').fill("250.75");
    await terms.locator('input[name="paymentTermDays"]').fill("45");
    await terms.locator('select[name="creditPolicy"]').selectOption("WARN");
    await terms.locator('input[name="customerGroup"]').fill("Wholesale");
    await terms.locator('textarea[name="creditNote"]').fill("Updated terms");
    await terms.getByRole("button").click();
    await expect.poll(() => new URL(page.url()).searchParams.get("updated")).toBe("1");
    expect((await db.query('SELECT balance::text, "creditLimit"::text, "creditPolicy", "paymentTermDays", "creditNote", "customerGroup" FROM "Customer" WHERE id = $1', [primaryCustomerId])).rows)
      .toEqual([{ balance: "42.50", creditLimit: "250.75", creditPolicy: "WARN", paymentTermDays: 45, creditNote: "Updated terms", customerGroup: "Wholesale" }]);

    await page.goto(`/customers/${primaryCustomerId}`);
    const invalidTerms = main().locator('details:has(select[name="creditPolicy"])');
    await invalidTerms.locator("summary").click();
    await invalidTerms.locator('input[name="creditLimit"]').fill("-1");
    await invalidTerms.locator('input[name="paymentTermDays"]').fill("366");
    expect(await invalidTerms.locator('input[name="paymentTermDays"]').evaluate(input =>
      input instanceof HTMLInputElement && input.validity.rangeOverflow,
    )).toBe(true);
    await invalidTerms.locator("form").evaluate(form => {
      if (!(form instanceof HTMLFormElement)) throw new Error("Expected terms form");
      form.noValidate = true;
    });
    await invalidTerms.getByRole("button").click();
    await expect.poll(() => new URL(page.url()).searchParams.get("error")).toBe("creditTerms");
    await expect(main().getByRole("alert")).toHaveCount(1);
    expect((await db.query('SELECT "creditLimit"::text, "paymentTermDays", "creditPolicy" FROM "Customer" WHERE id = $1', [primaryCustomerId])).rows)
      .toEqual([{ creditLimit: "250.75", paymentTermDays: 45, creditPolicy: "WARN" }]);

    await page.goto(`/customers/${foreignCustomerId}`);
    await expect(page.getByText(foreignName, { exact: true })).toHaveCount(0);
    await login(foreignOwnerEmail);
    await page.goto(`/customers/${primaryCustomerId}`);
    await expect(page.getByText("Customer Alpha Updated", { exact: true })).toHaveCount(0);
    await page.goto("/customers");
    await expect(page).toHaveURL(/\/customers$/);
    await expect(page.getByText(primaryName, { exact: true })).toHaveCount(0);
    await login(cashierEmail);
    await page.goto("/customers");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText("Customer Alpha Updated", { exact: true })).toHaveCount(0);

    await login(managerEmail);
    await page.goto(`/customers/${primaryCustomerId}`);
    await expect(main().getByText("Customer Alpha Updated", { exact: true })).toBeVisible();
    await main().locator('a[href="/customers"]').click();
    await expect(page).toHaveURL(/\/customers$/);
    await expect(page.getByText("Customer Alpha Updated", { exact: true })).toBeVisible();
  } finally {
    await db.end().catch(() => undefined);
  }
});
