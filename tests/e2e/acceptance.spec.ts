import { createHash, randomBytes, randomUUID } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("owner signs in, creates a barcoded product, and completes a cash sale", async ({
  page,
}) => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");

  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.delete("schema");
  const database = new Client({ connectionString: databaseUrl.toString() });
  const suffix = randomUUID();
  const password = `${randomUUID()}Aa1!`;
  const email = `e2e-${suffix}@integration.invalid`;
  const storeId = `e2e-store-${suffix}`;
  await database.connect();

  try {
    await database.query(
      'INSERT INTO "Store" ("id", "name", "updatedAt") VALUES ($1, $2, NOW())',
      [storeId, `E2E store ${suffix}`],
    );
    await database.query(
      'INSERT INTO "User" ("id", "name", "email", "passwordHash", "role", "emailVerified", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, $5, NOW())',
      [`e2e-user-${suffix}`, "E2E owner", email, await hash(password, 10), storeId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page).toHaveURL(/\/$/);

    const productName = `E2E ürün ${suffix.slice(0, 8)}`;
    const barcode = `869${Date.now().toString().slice(-10)}`;
    await page.goto("/products/new");
    await page.locator("#name").fill(productName);
    await page.locator("#barcodes").fill(barcode);
    await page.locator("#purchasePrice").fill("7.00");
    await page.locator("#salePrice").fill("12.50");
    await page.locator("#vatRate").fill("20");
    await page.locator("#quantity").fill("5");
    await page.locator("#minStock").fill("1");
    await page.getByRole("button", { name: "Ürünü kaydet" }).click();
    await expect(page).toHaveURL(/\/products\/[^/]+\?created=1$/);
    await expect(page.getByRole("heading", { name: productName })).toBeVisible();

    await page.goto("/cash");
    await page.getByLabel("Açılış nakdi").fill("100.00");
    await page.getByRole("button", { name: "Kasayı aç" }).click();
    await expect(page.getByText("Açık kasa")).toBeVisible();

    await page.goto("/sales");
    const scanner = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
    await scanner.fill(barcode);
    await scanner.press("Enter");
    await expect(page.getByRole("heading", { name: "Satış sepeti" })).toBeVisible();
    await page.getByLabel("Alınan nakit").fill("20.00");
    await expect(page.getByText("Para üstü")).toBeVisible();
    await page.getByRole("button", { name: "Satışı tamamla" }).click();
    await expect(page.getByRole("status")).toContainText("Satış tamamlandı");

    const inventory = await database.query<{ quantity: string }>(
      'SELECT i."quantity"::text AS quantity FROM "Inventory" i JOIN "Product" p ON p."id" = i."productId" WHERE p."storeId" = $1 AND p."name" = $2',
      [storeId, productName],
    );
    const sales = await database.query<{
      total: string;
      cashReceived: string;
      changeDue: string;
    }>(
      'SELECT s."total"::text AS total, s."cashReceived"::text AS "cashReceived", s."changeDue"::text AS "changeDue" FROM "Sale" s JOIN "SaleItem" si ON si."saleId" = s."id" JOIN "Product" p ON p."id" = si."productId" WHERE s."storeId" = $1 AND p."name" = $2',
      [storeId, productName],
    );
    expect(inventory.rows[0]?.quantity).toBe("4.000");
    expect(sales.rows).toHaveLength(1);
    expect(sales.rows[0]).toMatchObject({
      total: "12.50",
      cashReceived: "20.00",
      changeDue: "7.50",
    });
  } finally {
    await database.end();
  }
});

test("password-reset page gives an account-neutral confirmation", async ({
  page,
}) => {
  await page.goto("/forgot-password");
  await page
    .getByPlaceholder("E-posta adresiniz")
    .fill(`missing-${randomUUID()}@integration.invalid`);
  await page
    .getByRole("button", { name: "Sıfırlama bağlantısı gönder" })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "Bu e-posta kayıtlıysa şifre sıfırlama bağlantısı gönderilecektir.",
  );
});

test("valid reset token changes the password once and invalidates the token", async ({
  page,
}) => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");

  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.delete("schema");
  const database = new Client({ connectionString: databaseUrl.toString() });
  const suffix = randomUUID();
  const storeId = `reset-store-${suffix}`;
  const userId = `reset-user-${suffix}`;
  const token = randomBytes(32).toString("hex");
  const hashedToken = createHash("sha256").update(token).digest("hex");
  const email = `reset-${suffix}@integration.invalid`;
  const oldPasswordHash = await hash(`${randomUUID()}Aa1!`, 10);
  const newPassword = `${randomUUID()}Bb2!`;
  await database.connect();

  try {
    await database.query(
      'INSERT INTO "Store" ("id", "name", "updatedAt") VALUES ($1, $2, NOW())',
      [storeId, `Reset E2E store ${suffix}`],
    );
    await database.query(
      'INSERT INTO "User" ("id", "name", "email", "passwordHash", "role", "emailVerified", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, $5, NOW())',
      [userId, "Reset E2E owner", email, oldPasswordHash, storeId],
    );
    await database.query(
      'INSERT INTO "PasswordResetToken" ("id", "token", "userId", "expiresAt") VALUES ($1, $2, $3, NOW() + INTERVAL \'15 minutes\')',
      [`reset-token-${suffix}`, hashedToken, userId],
    );

    await page.goto(`/reset-password#token=${token}`);
    await page.locator("#password").fill(newPassword);
    await page.locator("#confirmPassword").fill(newPassword);
    await page.getByRole("button", { name: "Şifremi Güncelle" }).click();
    await expect(page).toHaveURL(/\/login\?reset=success$/);

    const updatedUser = await database.query<{
      passwordHash: string;
      authVersion: number;
    }>(
      'SELECT "passwordHash", "authVersion" FROM "User" WHERE "id" = $1',
      [userId],
    );
    const remainingTokens = await database.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM "PasswordResetToken" WHERE "userId" = $1',
      [userId],
    );
    expect(await compare(newPassword, updatedUser.rows[0].passwordHash)).toBe(true);
    expect(updatedUser.rows[0].authVersion).toBe(1);
    expect(remainingTokens.rows[0].count).toBe("0");

    await page.goto(`/reset-password#token=${token}`);
    await page.locator("#password").fill(newPassword);
    await page.locator("#confirmPassword").fill(newPassword);
    await page.getByRole("button", { name: "Şifremi Güncelle" }).click();
    await expect(
      page.getByText("Bağlantı geçersiz veya süresi dolmuş.", {
        exact: true,
      }),
    ).toBeVisible();
  } finally {
    await database.end();
  }
});
