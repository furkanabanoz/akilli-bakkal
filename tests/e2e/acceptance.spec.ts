import { createHash, randomBytes, randomUUID } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("owner completes all online payment methods and recovers a lost sale response", async ({
  page,
}) => {
  const connectionString = process.env.DATABASE_URL;
  if (process.env.UI_CAPTURE) test.setTimeout(120000);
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

    await page.goto("/pos-devices");
    await expect(page).toHaveURL(/\/sales$/);
    await page.goto("/");

    await page
      .getByRole("button", { name: "Sayfalar ve işlemler içinde ara" })
      .click();
    const navigationDialog = page.getByRole("dialog", {
      name: "Hızlı gezinme",
    });
    await expect(navigationDialog).toBeVisible();
    await navigationDialog
      .getByLabel("Sayfalar ve işlemler içinde ara")
      .fill("ürün");
    await expect(navigationDialog.getByRole("link", { name: "Ürün Kataloğu" })).toBeVisible();
    await navigationDialog
      .getByLabel("Sayfalar ve işlemler içinde ara")
      .press("Escape");
    await expect(navigationDialog).toBeHidden();

    const initialDarkTheme = await page.locator("html").evaluate((element) =>
      element.classList.contains("dark"),
    );
    const themeToggle = page.getByRole("button", {
      name: "Açık ve koyu tema arasında geçiş yap",
    });
    await themeToggle.click();
    await expect
      .poll(() =>
        page.locator("html").evaluate((element) =>
          element.classList.contains("dark"),
        ),
      )
      .toBe(!initialDarkTheme);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("akilli-bakkal-theme")))
      .toBe(initialDarkTheme ? "light" : "dark");
    await themeToggle.click();

    const navigation = page.getByRole("complementary", { name: "Ana gezinme" });
    for (const width of [360, 390, 768, 1024, 1366, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      if (width < 1024) {
        const mobileNavigation = page.getByRole("dialog", { name: "Ana gezinme" });
        await expect(mobileNavigation).not.toBeVisible();
        await page
          .getByRole("button", { name: "Navigasyon menüsünü aç" })
          .click();
        await expect(mobileNavigation).toBeInViewport();
        await mobileNavigation
          .getByRole("button", { name: "Menüyü kapat" })
          .click();
        await expect(mobileNavigation).not.toBeVisible();
      } else {
        await expect(navigation).toBeInViewport();
      }

      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }

    await page.setViewportSize({ width: 1366, height: 900 });
    const productName = `E2E ürün ${suffix.slice(0, 8)}`;
    const barcode = `869${Date.now().toString().slice(-10)}`;
    await page.goto("/products/new");
    await page.locator("#name").fill(productName);
    await Promise.all([
      page.waitForEvent("dialog", { timeout: 10_000 }).then(async warning => {
        expect(warning.message()).toContain("Kaydedilmemiş değişiklikler");
        await warning.dismiss();
      }),
      page.getByRole("navigation", { name: "Sayfa konumu" })
        .getByRole("link", { name: "Ürün Kataloğu", exact: true }).click(),
    ]);
    await expect(page.locator("#name")).toHaveValue(productName);
    await page.locator("#barcodes").fill(barcode);
    await page.locator("#purchasePrice").fill("7.00");
    await page.locator("#salePrice").fill("12.50");
    await page.locator("#vatRate").fill("20");
    await page.locator("#quantity").fill("5");
    await page.locator("#minStock").fill("1");
    await page.getByRole("button", { name: "Ürünü kaydet" }).click();
    await expect(page).toHaveURL(/\/products\/[^/]+\?created=1$/);
    await expect(page.getByRole("heading", { name: productName })).toBeVisible();

    await page.goto("/");
    await page
      .getByRole("button", { name: "Sayfalar ve işlemler içinde ara" })
      .click();
    const recordSearchDialog = page.getByRole("dialog", {
      name: "Hızlı gezinme",
    });
    await recordSearchDialog
      .getByLabel("Sayfalar ve işlemler içinde ara")
      .fill(productName);
    const matchingProduct = recordSearchDialog.getByRole("link", {
      name: new RegExp(productName),
    });
    await expect(matchingProduct).toBeVisible();
    await matchingProduct.click();
    await expect(page.getByRole("heading", { name: productName })).toBeVisible();

    await page.goto("/cash");
    await page.getByLabel("Açılış nakdi").fill("100.00");
    await page.getByRole("button", { name: "Kasayı aç" }).click();
    await expect(page.getByText("Açık kasa", { exact: true })).toBeVisible();

    const cardOption = page.getByRole("button", { name: "Kart", exact: true });
    const multipleOption = page.getByRole("button", { name: "Çoklu ödeme" });
    const unavailableHealth = (route: import("@playwright/test").Route) => route.abort();
    await page.route("**/api/pos-health", unavailableHealth);
    await page.goto("/sales");
    await expect(cardOption).toBeDisabled();
    await expect(multipleOption).toBeDisabled();
    await page.unroute("**/api/pos-health", unavailableHealth);
    await expect(cardOption).toBeEnabled();
    await expect(multipleOption).toBeEnabled();
    const scanner = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
    // The normal cashier surface is receipt-first. Product browsing can be
    // opened, resized and closed without changing a sale or its payment.
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 1600, height: 1000 });
    const productPanel = page.locator("#pos-product-panel");
    const cartPanel = page.locator("#pos-cart");
    const divider = page.getByRole("separator", { name: "Sepet genişliği" });
    await expect(productPanel).toBeHidden();
    await page.getByRole("button", { name: "Ürünlerim", exact: true }).click();
    await expect(productPanel).toBeVisible();
    await expect(divider).toBeVisible();
    await expect(divider).toHaveAttribute("aria-valuenow", "60");
    await divider.press("ArrowRight");
    await expect(divider).toHaveAttribute("aria-valuenow", "65");
    await divider.press("Home");
    await expect(divider).toHaveAttribute("aria-valuenow", "35");
    await divider.press("End");
    await expect(divider).toHaveAttribute("aria-valuenow", "78");
    await divider.dblclick();
    await expect(divider).toHaveAttribute("aria-valuenow", "60");
    const before = (await cartPanel.boundingBox())!.width;
    await divider.scrollIntoViewIfNeeded();
    const handle = (await divider.boundingBox())!;
    const x = handle.x + handle.width / 2;
    const y = handle.y + Math.min(handle.height / 2, 100);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await cartPanel.boundingBox())!.width).toBeGreaterThan(before + 15);
    const savedWidth = await divider.getAttribute("aria-valuenow");
    await page.reload();
    await expect(productPanel).toBeHidden();
    await page.getByRole("button", { name: "Ürünlerim", exact: true }).click();
    await expect(divider).toHaveAttribute("aria-valuenow", savedWidth!);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(divider).toBeHidden();
    await expect(productPanel).toBeVisible();
    await page.getByRole("button", { name: "Ürünleri gizle", exact: true }).click();
    await expect(productPanel).toBeHidden();
    await expect(page.getByRole("region", { name: "Ödeme", exact: true })).toBeVisible();
    if (viewport) await page.setViewportSize(viewport);
    await expect(scanner).toBeFocused();

    await scanner.fill(barcode);
    await scanner.press("Enter");
    await expect(page.getByRole("heading", { name: "Satış sepeti" })).toBeVisible();
    await page.getByLabel("Alınan nakit").fill("20.00");
    await expect(page.getByText("Para üstü")).toBeVisible();
    const loseSaleResponse = async (route: import("@playwright/test").Route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.abort("connectionreset");
    };
    await page.route("**/sales", loseSaleResponse);
    await page.getByRole("button", { name: "Satışı tamamla" }).click();
    const confirmPreviousSale = page.getByRole("button", {
      name: "Önceki satışın sonucunu doğrula",
    });
    await expect(confirmPreviousSale).toBeVisible();
    await page.unroute("**/sales", loseSaleResponse);
    page.once("dialog", (dialog) => void dialog.accept());
    await page.reload();
    await expect(confirmPreviousSale).toBeVisible();

    const secondTab = await page.context().newPage();
    await secondTab.goto("/sales");
    const confirmInSecondTab = secondTab.getByRole("button", {
      name: "Önceki satışın sonucunu doğrula",
    });
    await expect(confirmInSecondTab).toBeVisible();
    const heldRetry = Promise.withResolvers<void>();
    await page.route("**/sales", async (route) => {
      if (route.request().method() === "POST") {
        await heldRetry.promise;
      }
      await route.continue();
    });
    try {
      await Promise.all([
        page.waitForRequest(
          (request) => new URL(request.url()).pathname === "/sales" && request.method() === "POST",
          { timeout: 10_000 },
        ),
        confirmPreviousSale.click(),
      ]);
      await confirmInSecondTab.click();
      await expect(secondTab.getByText("Bekleyen bir online satış var.", { exact: false }))
        .toBeVisible();
    } finally {
      heldRetry.resolve();
      await secondTab.close();
    }
    await expect(page.getByRole("status").filter({ hasText: "Satış tamamlandı" })).toBeVisible();

    await page.goto("/sales");
    const mixedScanner = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
    await mixedScanner.fill(barcode);
    await mixedScanner.press("Enter");
    await page.getByRole("button", { name: "Çoklu ödeme" }).click();
    await page.getByLabel("Nakit ödeme tutarı").fill("5.00");
    await page.getByLabel("Kart ödeme tutarı").fill("7.50");
    await page.getByLabel("Alınan nakit").fill("6.00");
    if (process.env.UI_CAPTURE) {
      for (const [width, height] of [[1024, 768], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        await expect(page.getByRole("form", { name: "Ödeme yöntemi" })).toBeVisible();
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.locator("[data-pos-layout]").screenshot({
          path: test.info().outputPath(`checkout-${width}.png`),
          animations: "disabled",
        });
      }
    }
    await page.getByRole("button", { name: "Satışı tamamla" }).click();
    await page.getByRole("button", { name: "Harici ödemeyi aldım, satışı kaydet" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Satış tamamlandı" })).toBeVisible();

    await page.goto("/sales");
    await mixedScanner.fill(barcode);
    await mixedScanner.press("Enter");
    await cardOption.click();
    await page.getByRole("button", { name: "Satışı tamamla" }).click();
    await page.getByRole("button", { name: "Harici ödemeyi aldım, satışı kaydet" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Satış tamamlandı" })).toBeVisible();

    await database.query(
      'INSERT INTO "Customer" ("id", "storeId", "name", "updatedAt") VALUES ($1, $2, $3, NOW())',
      [`customer-${suffix}`, storeId, "Kabul Testi Müşterisi"],
    );
    await page.goto("/sales");
    await mixedScanner.fill(barcode);
    await mixedScanner.press("Enter");
    await page.getByRole("button", { name: "Veresiye", exact: true }).click();
    await page.getByPlaceholder("Müşteri adının en az 2 harfini yazın").fill("Kabul Testi");
    await page.getByRole("button", { name: "Kabul Testi Müşterisi", exact: true }).click();
    await page.getByRole("button", { name: "Satışı tamamla" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Satış tamamlandı" })).toBeVisible();

    const customer = await database.query<{ balance: string }>(
      'SELECT "balance"::text FROM "Customer" WHERE "id" = $1 AND "storeId" = $2',
      [`customer-${suffix}`, storeId],
    );
    expect(customer.rows).toEqual([{ balance: "12.50" }]);

    const inventory = await database.query<{ quantity: string }>(
      'SELECT i."quantity"::text AS quantity FROM "Inventory" i JOIN "Product" p ON p."id" = i."productId" WHERE p."storeId" = $1 AND p."name" = $2',
      [storeId, productName],
    );
    const sales = await database.query<{
      total: string;
      cashReceived: string;
      changeDue: string;
      paymentMethod: string;
    }>(
      'SELECT s."total"::text AS total, s."cashReceived"::text AS "cashReceived", s."changeDue"::text AS "changeDue", s."paymentMethod"::text AS "paymentMethod" FROM "Sale" s JOIN "SaleItem" si ON si."saleId" = s."id" JOIN "Product" p ON p."id" = si."productId" WHERE s."storeId" = $1 AND p."name" = $2 ORDER BY s."createdAt"',
      [storeId, productName],
    );
    const mixedPayments = await database.query<{
      method: string;
      amount: string;
    }>(
      'SELECT sp."method"::text AS method, sp."amount"::text AS amount FROM "SalePayment" sp JOIN "Sale" s ON s."id" = sp."saleId" WHERE s."storeId" = $1 AND s."paymentMethod" = \'MIXED\' ORDER BY sp."method"',
      [storeId],
    );
    expect(inventory.rows[0]?.quantity).toBe("1.000");
    expect(sales.rows.map((sale) => sale.paymentMethod)).toEqual(["CASH", "MIXED", "CARD", "CREDIT"]);
    expect(sales.rows[0]).toMatchObject({
      total: "12.50",
      cashReceived: "20.00",
      changeDue: "7.50",
      paymentMethod: "CASH",
    });
    expect(sales.rows[1]).toMatchObject({
      total: "12.50",
      cashReceived: "6.00",
      changeDue: "1.00",
      paymentMethod: "MIXED",
    });
    expect(mixedPayments.rows).toEqual([
      { method: "CASH", amount: "5.00" },
      { method: "CARD", amount: "7.50" },
    ]);
    const reconciled = await database.query(
      `SELECT s."paymentMethod"::text AS method,
        (SELECT COUNT(*)::int FROM "StockMovement" m WHERE m."saleId" = s.id) AS stock,
        (SELECT COUNT(*)::int FROM "CashMovement" m WHERE m."saleId" = s.id) AS cash,
        (SELECT COUNT(*)::int FROM "JournalEntry" j
          WHERE j."storeId" = s."storeId" AND j."sourceType" = 'SALE' AND j."sourceId" = s.id
        ) AS journals,
        (SELECT SUM(l.debit - l.credit)::text FROM "JournalLine" l
          JOIN "JournalEntry" j ON j.id = l."journalEntryId"
          WHERE j."storeId" = s."storeId" AND j."sourceType" = 'SALE' AND j."sourceId" = s.id
        ) AS difference
       FROM "Sale" s WHERE s."storeId" = $1 ORDER BY s."createdAt"`,
      [storeId],
    );
    expect(reconciled.rows).toEqual([
      { method: "CASH", stock: 1, cash: 1, journals: 1, difference: "0.00" },
      { method: "MIXED", stock: 1, cash: 2, journals: 1, difference: "0.00" },
      { method: "CARD", stock: 1, cash: 1, journals: 1, difference: "0.00" },
      { method: "CREDIT", stock: 1, cash: 0, journals: 1, difference: "0.00" },
    ]);
    const receipt = await database.query<{ id: string }>(
      'SELECT id FROM "Sale" WHERE "storeId" = $1 AND "paymentMethod" = \'CASH\'',
      [storeId],
    );
    await page.goto(`/sales/history/${receipt.rows[0].id}`);
    const width = page.getByLabel("Çıktı genişliği");
    // Print hides controls, so switch formats in the normal view before measuring.
    for (const [format, printableMm] of [["58", 48], ["80", 72]] as const) {
      await page.emulateMedia({ media: "screen" });
      await width.selectOption(format);
      await page.emulateMedia({ media: "print" });
      await expect.poll(() => page.locator("#sale-receipt").evaluate(
        (element) => Number.parseFloat(getComputedStyle(element).maxWidth),
      )).toBeCloseTo(printableMm * 96 / 25.4, 2);
      await expect(page.getByText("Satış fişi", { exact: true })).toBeVisible();
    }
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
