import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";

test("campaign CRUD, scope, limits, dates and active toggle", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const categoryId = randomUUID();
  const foreignCategoryId = randomUUID();
  const productId = randomUUID();
  const foreignProductId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const main = () => page.locator('main[data-ui-page="products"]');
  const campaignForm = () => main().locator("form").first();
  const fillBase = async (input: { name: string; product?: string; category?: string; kind?: string; value?: string; minimum?: string; maximum?: string; priority?: string; start?: string; end?: string }) => {
    await campaignForm().locator('input[name="name"]').fill(input.name);
    await campaignForm().locator('select[name="productId"]').selectOption(input.product ?? "");
    await campaignForm().locator('select[name="categoryId"]').selectOption(input.category ?? "");
    await campaignForm().locator('select[name="kind"]').selectOption(input.kind ?? "PERCENT");
    await campaignForm().locator('input[name="value"]').fill(input.value ?? "15");
    await campaignForm().locator('input[name="minimum"]').fill(input.minimum ?? "1");
    await campaignForm().locator('input[name="maximum"]').fill(input.maximum ?? "");
    await campaignForm().locator('input[name="priority"]').fill(input.priority ?? "3");
    await campaignForm().locator('input[name="start"]').fill(input.start ?? "2030-01-01T00:00");
    await campaignForm().locator('input[name="end"]').fill(input.end ?? "2030-01-02T00:00");
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())',
      [storeId, "Campaign E2E store", foreignStoreId, "Foreign campaign store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Campaign owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $6, NOW())',
      [categoryId, "Campaign local category", storeId, foreignCategoryId, "Foreign campaign category", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", "categoryId", unit, "purchasePrice", "salePrice", "vatRate", "minStock", active, "updatedAt") VALUES ($1, $2, $3, $4, \'PIECE\', 5.00, 10.00, 20.00, 0, TRUE, NOW()), ($5, $6, $7, $8, \'PIECE\', 2.00, 8.00, 20.00, 0, TRUE, NOW())',
      [productId, "Campaign local product", storeId, categoryId, foreignProductId, "Foreign campaign product", foreignStoreId, foreignCategoryId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/products/campaigns");
    await expect(main().getByText(/Hen.*kampanya yok/i)).toBeVisible();
    await expect(main().locator('select[name="productId"] option').filter({ hasText: "Campaign local product" })).toHaveCount(1);
    await expect(main().locator('select[name="productId"] option').filter({ hasText: "Foreign campaign product" })).toHaveCount(0);
    await expect(main().getByRole("link", { name: /Kay.*kampanyalara git/i })).toHaveAttribute("href", "#campaign-list");

    await fillBase({ name: "Product campaign", product: productId, value: "20", minimum: "2", maximum: "6", priority: "7" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?saved=1$/);
    const campaignId = (await db.query('SELECT id FROM "Campaign" WHERE "storeId" = $1 AND name = $2', [storeId, "Product campaign"])).rows[0].id as string;
    expect((await db.query('SELECT name, "productId", "categoryId", kind, value::text, "minimumQuantity"::text, "maximumDiscount"::text, priority, active FROM "Campaign" WHERE id = $1', [campaignId])).rows)
      .toEqual([{ name: "Product campaign", productId, categoryId: null, kind: "PERCENT", value: "20.00", minimumQuantity: "2.000", maximumDiscount: "6.00", priority: 7, active: false }]);
    await expect(main().getByRole("status")).toContainText(/Kampanya kaydedildi/i);

    const row = () => main().locator("li").filter({ hasText: "Product campaign" });
    await row().getByRole("link", { name: /D.*zenle/i }).click();
    await expect(campaignForm().locator('input[name="campaignId"]')).toHaveValue(campaignId);
    await fillBase({ name: "Updated product campaign", product: productId, kind: "FIXED", value: "2", minimum: "1", maximum: "4", priority: "9" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?saved=1$/);
    expect((await db.query('SELECT name, kind, value::text, "minimumQuantity"::text, "maximumDiscount"::text, priority FROM "Campaign" WHERE id = $1', [campaignId])).rows)
      .toEqual([{ name: "Updated product campaign", kind: "FIXED", value: "2.00", minimumQuantity: "1.000", maximumDiscount: "4.00", priority: 9 }]);

    const updatedRow = () => main().locator("li").filter({ hasText: "Updated product campaign" });
    await updatedRow().getByRole("button", { name: /Etkinle.*tir/i }).click();
    await expect(page).toHaveURL(/\/products\/campaigns\?saved=1$/);
    await expect.poll(async () => (await db.query('SELECT active FROM "Campaign" WHERE id = $1', [campaignId])).rows[0].active).toBe(true);
    await updatedRow().getByRole("button", { name: /Devre d.*b.*rak/i }).click();
    await expect(page).toHaveURL(/\/products\/campaigns\?saved=1$/);
    await expect.poll(async () => (await db.query('SELECT active FROM "Campaign" WHERE id = $1', [campaignId])).rows[0].active).toBe(false);

    await page.goto("/products/campaigns");
    await fillBase({ name: "Category campaign", category: categoryId, kind: "FIXED", value: "1.50", minimum: "1", priority: "2" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?saved=1$/);
    expect((await db.query('SELECT "productId", "categoryId", value::text FROM "Campaign" WHERE "storeId" = $1 AND name = $2', [storeId, "Category campaign"])).rows)
      .toEqual([{ productId: null, categoryId, value: "1.50" }]);

    await page.goto("/products/campaigns");
    await fillBase({ name: "Missing scope", value: "10" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?error=validation$/);
    await expect(main().getByRole("alert")).toBeVisible();

    await page.goto("/products/campaigns");
    await fillBase({ name: "Both scopes", product: productId, category: categoryId, value: "10" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?error=validation$/);

    await page.goto("/products/campaigns");
    await fillBase({ name: "Percent over limit", product: productId, value: "101" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?error=validation$/);

    await page.goto("/products/campaigns");
    await fillBase({ name: "Zero minimum", product: productId, minimum: "0" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?error=validation$/);

    await page.goto("/products/campaigns");
    await fillBase({ name: "End before start", product: productId, start: "2030-01-02T00:00", end: "2030-01-01T00:00" });
    await campaignForm().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?error=validation$/);
    await main().locator('a[href="/products"]').click();
    await expect(page).toHaveURL(/\/products$/);
  } finally {
    await db.end().catch(() => undefined);
  }
});

test("campaign-offer positive, expiry and foreign-product boundaries", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const categoryId = randomUUID();
  const foreignCategoryId = randomUUID();
  const productId = randomUUID();
  const foreignProductId = randomUUID();
  const campaignId = randomUUID();
  const expiredCampaignId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())',
      [storeId, "Campaign offer E2E store", foreignStoreId, "Foreign offer store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Campaign offer owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $6, NOW())',
      [categoryId, "Offer local category", storeId, foreignCategoryId, "Offer foreign category", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", "categoryId", unit, "purchasePrice", "salePrice", "vatRate", "minStock", active, "updatedAt") VALUES ($1, $2, $3, $4, \'PIECE\', 4.00, 10.00, 20.00, 0, TRUE, NOW()), ($5, $6, $7, $8, \'PIECE\', 2.00, 8.00, 20.00, 0, TRUE, NOW())',
      [productId, "Offer local product", storeId, categoryId, foreignProductId, "Offer foreign product", foreignStoreId, foreignCategoryId],
    );
    await db.query(
      'INSERT INTO "Campaign" (id, "storeId", name, "productId", "categoryId", "startsAt", "endsAt", priority, "minimumQuantity", "maximumDiscount", kind, value, active, "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, NULL, NOW() - INTERVAL \'1 day\', NOW() + INTERVAL \'1 day\', 8, 2.000, 6.00, \'PERCENT\', 20.00, TRUE, NOW(), NOW()), ($5, $2, $6, $4, NULL, NOW() - INTERVAL \'2 days\', NOW() - INTERVAL \'1 day\', 1, 1.000, NULL, \'FIXED\', 1.00, TRUE, NOW(), NOW())',
      [campaignId, storeId, "Offer active campaign", productId, expiredCampaignId, "Offer expired campaign"],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);

    const quote = await page.request.post("/api/sales/campaign-offer", {
      data: { items: [{ productId, quantity: "3" }], discount: "1" },
    });
    expect(quote.status()).toBe(200);
    expect(await quote.json()).toMatchObject({
      subtotal: "30.00",
      discountTotal: "7.00",
      total: "23.00",
      lines: [{ productId, gross: "30.00", discountAmount: "7.00", lineTotal: "23.00" }],
      applied: [{ productId, campaignId, discount: "6.00" }],
    });

    await db.query('UPDATE "Campaign" SET active = FALSE, "updatedAt" = NOW() WHERE id = $1', [campaignId]);
    const expiredOnly = await page.request.post("/api/sales/campaign-offer", {
      data: { items: [{ productId, quantity: "3" }], discount: "1" },
    });
    expect(expiredOnly.status()).toBe(200);
    expect(await expiredOnly.json()).toMatchObject({
      subtotal: "30.00",
      discountTotal: "1.00",
      total: "29.00",
      lines: [{ productId, gross: "30.00", discountAmount: "1.00", lineTotal: "29.00" }],
      applied: [],
    });
    expect((await db.query('SELECT active FROM "Campaign" WHERE id = $1', [expiredCampaignId])).rows).toEqual([{ active: true }]);

    const foreign = await page.request.post("/api/sales/campaign-offer", {
      data: { items: [{ productId: foreignProductId, quantity: "1" }], discount: "0" },
    });
    expect(foreign.status()).toBe(400);
    expect(await foreign.json()).toEqual({ error: "campaign_offer_unavailable" });
  } finally {
    await db.end().catch(() => undefined);
  }
});

test("campaign UI creates buy-three and second-item rules with Turkey dates and cancel navigation", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const ownerId = randomUUID();
  const categoryId = randomUUID();
  const productId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const main = () => page.locator('main[data-ui-page="products"]');
  const form = () => main().locator("form").first();
  const fill = async (input: { name: string; kind: string; value: string; minimum: string; priority: string }) => {
    await form().locator('input[name="name"]').fill(input.name);
    await form().locator('select[name="productId"]').selectOption(productId);
    await form().locator('select[name="categoryId"]').selectOption("");
    await form().locator('select[name="kind"]').selectOption(input.kind);
    await form().locator('input[name="value"]').fill(input.value);
    await form().locator('input[name="minimum"]').fill(input.minimum);
    await form().locator('input[name="maximum"]').fill("");
    await form().locator('input[name="priority"]').fill(input.priority);
    await form().locator('input[name="start"]').fill("2030-01-01T00:00");
    await form().locator('input[name="end"]').fill("2030-01-02T00:00");
  };

  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW())', [storeId, "Campaign kinds E2E store"]);
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Campaign kinds owner", email, await hash(password, 10), storeId],
    );
    await db.query('INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW())', [categoryId, "Campaign kinds category", storeId]);
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", "categoryId", unit, "purchasePrice", "salePrice", "vatRate", "minStock", active, "updatedAt") VALUES ($1, $2, $3, $4, \'PIECE\', 5.00, 10.00, 20.00, 0, TRUE, NOW())',
      [productId, "Campaign kinds product", storeId, categoryId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/products/campaigns");
    const anchor = main().locator('a[href="#campaign-list"]');
    await anchor.click();
    await expect.poll(() => new URL(page.url()).hash).toBe("#campaign-list");

    await fill({ name: "Buy three campaign", kind: "BUY_THREE_PAY_TWO", value: "0", minimum: "3", priority: "11" });
    await form().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?saved=1$/);
    await page.goto("/products/campaigns");
    await fill({ name: "Second item campaign", kind: "SECOND_ITEM_PERCENT", value: "50", minimum: "2", priority: "12" });
    await form().getByRole("button").click();
    await expect(page).toHaveURL(/\/products\/campaigns\?saved=1$/);

    const saved = (await db.query(
      'SELECT name, kind, value::text, "minimumQuantity"::text, priority, "startsAt", "endsAt", "productId", "categoryId" FROM "Campaign" WHERE "storeId" = $1 ORDER BY name',
      [storeId],
    )).rows;
    expect(saved).toHaveLength(2);
    expect(saved.map(row => ({ ...row, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString() }))).toEqual([
      { name: "Buy three campaign", kind: "BUY_THREE_PAY_TWO", value: "0.00", minimumQuantity: "3.000", priority: 11, startsAt: "2029-12-31T21:00:00.000Z", endsAt: "2030-01-01T21:00:00.000Z", productId, categoryId: null },
      { name: "Second item campaign", kind: "SECOND_ITEM_PERCENT", value: "50.00", minimumQuantity: "2.000", priority: 12, startsAt: "2029-12-31T21:00:00.000Z", endsAt: "2030-01-01T21:00:00.000Z", productId, categoryId: null },
    ]);

    const secondRow = main().locator("li").filter({ hasText: "Second item campaign" });
    await secondRow.getByRole("link", { name: /D.*zenle/i }).click();
    await expect(page).toHaveURL(/\/products\/campaigns\?edit=/);
    await expect(form().locator('input[name="campaignId"]')).toHaveValue(/.+/);
    await expect(main().getByRole("link", { name: /D.*zenlemeden vazge/i })).toHaveAttribute("href", "/products/campaigns");
    await main().getByRole("link", { name: /D.*zenlemeden vazge/i }).click();
    await expect(page).toHaveURL(/\/products\/campaigns$/);
  } finally {
    await db.end().catch(() => undefined);
  }
});

test("campaign offer applies cap, minimum, priority, category scope and no stacking", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const ownerId = randomUUID();
  const capCategoryId = randomUUID();
  const secondCategoryId = randomUUID();
  const buyCategoryId = randomUUID();
  const belowCategoryId = randomUUID();
  const capProductId = randomUUID();
  const secondProductId = randomUUID();
  const buyProductId = randomUUID();
  const belowProductId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const nowStart = "NOW() - INTERVAL '1 hour'";
  const nowEnd = "NOW() + INTERVAL '1 hour'";
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW())', [storeId, "Campaign rules E2E store"]);
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Campaign rules owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Category" (id, name, "storeId", "updatedAt") VALUES ($1, $2, $3, NOW()), ($4, $5, $3, NOW()), ($6, $7, $3, NOW()), ($8, $9, $3, NOW())',
      [capCategoryId, "Cap category", storeId, secondCategoryId, "Second category", buyCategoryId, "Buy category", belowCategoryId, "Below category"],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", "categoryId", unit, "purchasePrice", "salePrice", "vatRate", "minStock", active, "updatedAt") VALUES ($1, $2, $3, $4, \'PIECE\', 5, 10, 20, 0, TRUE, NOW()), ($5, $6, $3, $7, \'PIECE\', 5, 20, 20, 0, TRUE, NOW()), ($8, $9, $3, $10, \'PIECE\', 5, 15, 20, 0, TRUE, NOW()), ($11, $12, $3, $13, \'PIECE\', 5, 10, 20, 0, TRUE, NOW())',
      [capProductId, "Cap product", storeId, capCategoryId, secondProductId, "Second product", secondCategoryId, buyProductId, "Buy product", buyCategoryId, belowProductId, "Below minimum product", belowCategoryId],
    );
    await db.query(
      `INSERT INTO "Campaign" (id, "storeId", name, "productId", "categoryId", "startsAt", "endsAt", priority, "minimumQuantity", "maximumDiscount", kind, value, active, "createdAt", "updatedAt") VALUES
      ($1, $2, 'Cap percent', $3, NULL, ${nowStart}, ${nowEnd}, 100, 1, 6, 'PERCENT', 20, TRUE, NOW(), NOW()),
      ($4, $2, 'Lower fixed no stack', $3, NULL, ${nowStart}, ${nowEnd}, 1, 1, NULL, 'FIXED', 9, TRUE, NOW(), NOW()),
      ($5, $2, 'Second item product priority', $6, NULL, ${nowStart}, ${nowEnd}, 90, 2, NULL, 'SECOND_ITEM_PERCENT', 50, TRUE, NOW(), NOW()),
      ($7, $2, 'Second category lower priority', NULL, $8, ${nowStart}, ${nowEnd}, 10, 1, NULL, 'PERCENT', 10, TRUE, NOW(), NOW()),
      ($9, $2, 'Buy three pay two', $10, NULL, ${nowStart}, ${nowEnd}, 80, 3, NULL, 'BUY_THREE_PAY_TWO', 0, TRUE, NOW(), NOW()),
      ($11, $2, 'Below minimum', $12, NULL, ${nowStart}, ${nowEnd}, 70, 6, NULL, 'PERCENT', 20, TRUE, NOW(), NOW())`,
      [randomUUID(), storeId, capProductId, randomUUID(), randomUUID(), secondProductId, randomUUID(), secondCategoryId, randomUUID(), buyProductId, randomUUID(), belowProductId],
    );

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    const response = await page.request.post("/api/sales/campaign-offer", {
      data: { items: [
        { productId: capProductId, quantity: "5" },
        { productId: secondProductId, quantity: "3" },
        { productId: buyProductId, quantity: "5" },
        { productId: belowProductId, quantity: "5" },
      ], discount: "0" },
    });
    expect(response.status()).toBe(200);
    const quote = await response.json();
    expect(quote.subtotal).toBe("235.00");
    expect(quote.discountTotal).toBe("31.00");
    expect(quote.total).toBe("204.00");
    expect(Object.fromEntries(quote.lines.map((line: { productId: string; discountAmount: string; lineTotal: string }) => [line.productId, { discountAmount: line.discountAmount, lineTotal: line.lineTotal }])))
      .toEqual({
        [capProductId]: { discountAmount: "6.00", lineTotal: "44.00" },
        [secondProductId]: { discountAmount: "10.00", lineTotal: "50.00" },
        [buyProductId]: { discountAmount: "15.00", lineTotal: "60.00" },
        [belowProductId]: { discountAmount: "0.00", lineTotal: "50.00" },
      });
    expect(quote.applied.map((item: { productId: string; discount: string }) => [item.productId, item.discount]).sort())
      .toEqual([[capProductId, "6.00"], [secondProductId, "10.00"], [buyProductId, "15.00"]].sort());
  } finally {
    await db.end().catch(() => undefined);
  }
});

test("campaign edit rejects foreign hidden id and product mutation without writes", async ({ page }) => {
  test.setTimeout(60_000);
  page.setDefaultTimeout(15_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const localProductId = randomUUID();
  const foreignProductId = randomUUID();
  const localCampaignId = randomUUID();
  const foreignCampaignId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const main = () => page.locator('main[data-ui-page="products"]');
  await db.connect();
  try {
    await db.query('INSERT INTO "Store" (id, name, "accountingStatus", "updatedAt") VALUES ($1, $2, \'LEGACY\', NOW()), ($3, $4, \'LEGACY\', NOW())', [storeId, "Campaign scope E2E store", foreignStoreId, "Foreign campaign scope store"]);
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, active, "emailVerified", "authVersion", "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', TRUE, TRUE, 0, $5, NOW())',
      [ownerId, "Campaign scope owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "Product" (id, name, "storeId", unit, "purchasePrice", "salePrice", "vatRate", "minStock", active, "updatedAt") VALUES ($1, $2, $3, \'PIECE\', 5, 10, 20, 0, TRUE, NOW()), ($4, $5, $6, \'PIECE\', 5, 10, 20, 0, TRUE, NOW())',
      [localProductId, "Local scope product", storeId, foreignProductId, "Foreign scope product", foreignStoreId],
    );
    await db.query(
      'INSERT INTO "Campaign" (id, "storeId", name, "productId", "startsAt", "endsAt", priority, "minimumQuantity", kind, value, active, "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, NOW() - INTERVAL \'1 day\', NOW() + INTERVAL \'1 day\', 3, 1, \'PERCENT\', 10, FALSE, NOW(), NOW()), ($5, $6, $7, $8, NOW() - INTERVAL \'1 day\', NOW() + INTERVAL \'1 day\', 4, 1, \'FIXED\', 2, FALSE, NOW(), NOW())',
      [localCampaignId, storeId, "Local editable campaign", localProductId, foreignCampaignId, foreignStoreId, "Foreign protected campaign", foreignProductId],
    );
    const before = (await db.query(
      'SELECT id, "storeId", name, "productId", "categoryId", kind, value::text, priority, active FROM "Campaign" WHERE id IN ($1, $2) ORDER BY id',
      [localCampaignId, foreignCampaignId],
    )).rows;
    const auditBefore = (await db.query('SELECT count(*)::int AS count FROM "AuditEvent" WHERE "storeId" IN ($1, $2)', [storeId, foreignStoreId])).rows[0].count;

    await page.goto("/login");
    await page.getByLabel("E-posta adresi").fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
    const hydrationErrors: string[] = [];
    page.on("pageerror", error => { if (/hydration/i.test(error.message)) hydrationErrors.push(error.message); });
    for (const attack of ["foreign-id", "foreign-product", "both"] as const) {
      await page.goto(`/products/campaigns?edit=${localCampaignId}`);
      const campaignForm = main().locator("form").first();
      await expect(campaignForm).toHaveAttribute("data-hydrated", "true");
      await expect(campaignForm.locator('input[name="campaignId"]')).toHaveValue(localCampaignId);
      await expect(campaignForm.locator('select[name="productId"]')).toHaveValue(localProductId);
      if (attack !== "foreign-product") {
        await campaignForm.locator('input[name="campaignId"]').evaluate((input, id) => {
          (input as HTMLInputElement).value = String(id);
        }, foreignCampaignId);
        await expect(campaignForm.locator('input[name="campaignId"]')).toHaveValue(foreignCampaignId);
      }
      if (attack !== "foreign-id") {
        await campaignForm.locator('select[name="productId"]').evaluate((select, id) => {
          if (!(select instanceof HTMLSelectElement)) throw new Error("Expected product select");
          select.add(new Option("Foreign scope product", id));
          select.value = String(id);
        }, foreignProductId);
        await expect(campaignForm.locator('select[name="productId"]')).toHaveValue(foreignProductId);
      }
      await campaignForm.locator('select[name="categoryId"]').selectOption("");
      await campaignForm.getByRole("button").click();
      await expect.poll(() => new URL(page.url()).searchParams.get("error")).toBe("scope");
      expect((await db.query(
        'SELECT id, "storeId", name, "productId", "categoryId", kind, value::text, priority, active FROM "Campaign" WHERE id IN ($1, $2) ORDER BY id',
        [localCampaignId, foreignCampaignId],
      )).rows).toEqual(before);
      expect((await db.query('SELECT count(*)::int AS count FROM "AuditEvent" WHERE "storeId" IN ($1, $2)', [storeId, foreignStoreId])).rows[0].count).toBe(auditBefore);
    }
    expect(hydrationErrors).toEqual([]);
  } finally {
    await db.end().catch(() => undefined);
  }
});
