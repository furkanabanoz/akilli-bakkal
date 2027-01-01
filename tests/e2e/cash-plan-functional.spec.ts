import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { expect, test } from "@playwright/test";
import { Client } from "pg";
import { submitMutatedForm } from "./helpers/submit-mutated-form";

test("cash plan budgets, expenses, filters and tenant controls", async ({ page }) => {
  page.setDefaultTimeout(15_000);
  page.setDefaultNavigationTimeout(30_000);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  const storeId = randomUUID();
  const foreignStoreId = randomUUID();
  const ownerId = randomUUID();
  const email = `${ownerId}@integration.invalid`;
  const password = `${randomUUID()}Aa1!`;
  const rentId = randomUUID();
  const marketingId = randomUUID();
  const archivedId = randomUUID();
  const foreignCategoryId = randomUUID();
  const month = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit",
  }).format(new Date());
  const [year, monthNumber] = month.split("-").map(Number);
  const previousMonth = monthNumber === 1
    ? `${year - 1}-12`
    : `${year}-${String(monthNumber - 1).padStart(2, "0")}`;
  const nextMonth = monthNumber === 12
    ? `${year + 1}-01`
    : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
  const [nextYear, nextMonthNumber] = nextMonth.split("-").map(Number);

  const signIn = async () => {
    await page.goto("/login");
    const emailField = page.getByLabel("E-posta adresi");
    await expect(page.locator("form").filter({ has: emailField })).toHaveAttribute("method", "post");
    await expect(emailField).toBeEnabled();
    await emailField.fill(email);
    await page.getByLabel("Parola").fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/$/);
  };

  const expenseForm = () => page.locator("form").filter({ has: page.locator("#cash-expense") });
  const budgetForm = (categoryId: string) => page.getByRole("form", {
    name: `${categoryId === rentId ? "Kira" : "Marketing"} bütçesi`, exact: true,
  });
  const submitExpense = async (categoryId: string, amount: string, method: string, note: string) => {
    await page.goto("/cash");
    const form = expenseForm();
    await form.locator('select[name="categoryId"]').selectOption(categoryId);
    await form.locator('input[name="amount"]').fill(amount);
    await form.locator('select[name="method"]').selectOption(method);
    await form.locator('input[name="note"]').fill(note);
    await form.getByRole("button").click();
    await expect(form.locator("..").getByText("Gider kaydedildi.", { exact: true })).toBeVisible();
    await expectUrl("/cash", {});
  };
  const planSummary = async (planned: string, spent: string) => {
    await expect(page.locator("dl").first().locator("dd")).toHaveText([
      `${planned} TL`, `${spent} TL`,
    ]);
  };
  const expectUrl = async (pathname: string, params: Record<string, string>) => {
    await expect.poll(() => {
      const url = new URL(page.url());
      return {
        pathname: url.pathname,
        params: Object.fromEntries(
          [...url.searchParams.entries()].filter(([, value]) => value !== ""),
        ),
      };
    }).toEqual({ pathname, params });
  };

  await db.connect();
  try {
    await db.query(
      'INSERT INTO "Store" (id, name, "updatedAt") VALUES ($1, $2, NOW()), ($3, $4, NOW())',
      [storeId, "Cash plan E2E store", foreignStoreId, "Foreign cash store"],
    );
    await db.query(
      'INSERT INTO "User" (id, name, email, "passwordHash", role, "storeId", "updatedAt") VALUES ($1, $2, $3, $4, \'OWNER\', $5, NOW())',
      [ownerId, "Cash plan E2E owner", email, await hash(password, 10), storeId],
    );
    await db.query(
      'INSERT INTO "ExpenseCategory" (id, "storeId", name, active, "updatedAt") VALUES ($1, $2, $3, TRUE, NOW()), ($4, $2, $5, TRUE, NOW()), ($6, $2, $7, FALSE, NOW()), ($8, $9, $10, TRUE, NOW())',
      [rentId, storeId, "Kira", marketingId, "Marketing", archivedId, "Archived", foreignCategoryId, foreignStoreId, "Foreign category"],
    );
    await db.query(
      'INSERT INTO "CashSession" (id, "storeId", "openedByUserId", "openingAmount") VALUES ($1, $2, $3, 100)',
      [randomUUID(), storeId, ownerId],
    );

    await signIn();
    await page.goto("/cash");
    const categorySelect = expenseForm().locator('select[name="categoryId"]');
    await expect(categorySelect.locator(`option[value="${rentId}"]`)).toHaveCount(1);
    await expect(categorySelect.locator(`option[value="${marketingId}"]`)).toHaveCount(1);
    await expect(categorySelect.locator(`option[value="${archivedId}"]`)).toHaveCount(0);
    await expect(categorySelect.locator(`option[value="${foreignCategoryId}"]`)).toHaveCount(0);

    // Adversarial DOM changes must happen after hydration, not alter SSR markup mid-hydration.
    await expect.poll(() => categorySelect.evaluate(select =>
      Object.keys(select).some(key => key.startsWith("__reactProps$")),
    )).toBe(true);
    await categorySelect.evaluate((select, id) => {
      const option = document.createElement("option");
      option.value = String(id);
      option.textContent = "Foreign category";
      select.appendChild(option);
    }, foreignCategoryId);
    await categorySelect.selectOption(foreignCategoryId);
    await expenseForm().locator('input[name="amount"]').fill("9.00");
    await expenseForm().locator('select[name="method"]').selectOption("BANK_TRANSFER");
    await expenseForm().locator('input[name="note"]').fill("Foreign rejection");
    await expenseForm().getByRole("button").click();
    await expect(expenseForm().locator("..").getByText("Gider kategorisi bulunamadı veya arşivlenmiş.", { exact: true })).toBeVisible();
    await expectUrl("/cash", {});
    expect((await db.query('SELECT count(*)::int AS count FROM "Expense" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ count: 0 }]);

    await submitExpense(rentId, "25.50", "BANK_TRANSFER", "Rent transfer");
    await submitExpense(marketingId, "10.25", "CREDIT_CARD", "Marketing card");
    await submitExpense(rentId, "5.00", "CASH", "Cash supplies");
    await submitExpense(marketingId, "7.25", "DEBIT_CARD", "Debit supplies");
    expect((await db.query(
      'SELECT "categoryId", amount::text, "paymentChannel", method, note FROM "Expense" WHERE "storeId" = $1 ORDER BY note',
      [storeId],
    )).rows).toEqual([
      { categoryId: rentId, amount: "5.00", paymentChannel: "CASH", method: "CASH", note: "Cash supplies" },
      { categoryId: marketingId, amount: "7.25", paymentChannel: "DEBIT_CARD", method: "CARD", note: "Debit supplies" },
      { categoryId: marketingId, amount: "10.25", paymentChannel: "CREDIT_CARD", method: "CARD", note: "Marketing card" },
      { categoryId: rentId, amount: "25.50", paymentChannel: "BANK_TRANSFER", method: null, note: "Rent transfer" },
    ]);
    expect((await db.query('SELECT amount::text, method FROM "CashMovement" WHERE "storeId" = $1', [storeId])).rows)
      .toEqual([{ amount: "-5.00", method: "CASH" }]);

    await page.goto(`/cash/plan?month=${month}`);
    const historySection = page.locator("#expense-history").locator("xpath=..");
    await expect(page.locator('a[href="#expense-history"]')).toHaveCount(1);
    await page.locator('a[href="#expense-history"]').click();
    await expect.poll(() => new URL(page.url()).hash).toBe("#expense-history");
    await expect(historySection).toContainText("Rent transfer");
    await expect(historySection).toContainText("Marketing card");
    await expect(historySection).toContainText("Cash supplies");
    await expect(historySection).toContainText("Debit supplies");
    await page.locator('main[data-ui-page="business"] > header a[href="/cash"]').click();
    await expectUrl("/cash", {});
    await page.goto(`/cash/plan?month=${month}`);

    const goals = page.locator("form").filter({ has: page.locator('input[name="mode"][value="goals"]') });
    await goals.locator('input[name="dailyGoal"]').fill("100");
    await goals.locator('input[name="monthlyGoal"]').fill("3000");
    await goals.locator('input[name="contributionPct"]').fill("25");
    await goals.getByRole("button").click();
    await expectUrl("/cash/plan", { month, saved: "1" });
    expect((await db.query(
      'SELECT month, "dailyGoal"::text, "monthlyGoal"::text, "contributionPct"::text FROM "MonthlyPlan" WHERE "storeId" = $1 AND month = $2',
      [storeId, month],
    )).rows).toEqual([{ month, dailyGoal: "100.00", monthlyGoal: "3000.00", contributionPct: "25.00" }]);

    await page.goto(`/cash/plan?month=${month}`);
    const rentBudget = budgetForm(rentId);
    await rentBudget.locator('input[name="amount"]').fill("100");
    await rentBudget.locator('input[name="fixed"]').check();
    await rentBudget.locator('input[name="recurring"]').check();
    await rentBudget.getByRole("button").click();
    await expectUrl("/cash/plan", { month, saved: "1" });

    await page.goto(`/cash/plan?month=${month}`);
    const marketingBudget = budgetForm(marketingId);
    await marketingBudget.locator('input[name="amount"]').fill("50");
    await marketingBudget.locator('input[name="fixed"]').uncheck();
    await marketingBudget.locator('input[name="recurring"]').uncheck();
    await marketingBudget.getByRole("button").click();
    await expectUrl("/cash/plan", { month, saved: "1" });
    const budgetRows = (await db.query(
      'SELECT "categoryId", amount::text, fixed, recurring FROM "ExpenseBudget" WHERE "storeId" = $1 AND month = $2 ORDER BY "categoryId"',
      [storeId, month],
    )).rows.sort((a, b) => a.categoryId.localeCompare(b.categoryId));
    expect(budgetRows).toEqual([
      { categoryId: marketingId, amount: "50.00", fixed: false, recurring: false },
      { categoryId: rentId, amount: "100.00", fixed: true, recurring: true },
    ].sort((a, b) => a.categoryId.localeCompare(b.categoryId)));

    await page.goto(`/cash/plan?month=${month}`);
    await expect(page.getByText(/400\.00 TL/)).toHaveCount(1);
    const updatedGoals = page.locator("form").filter({ has: page.locator('input[name="mode"][value="goals"]') });
    await updatedGoals.locator('input[name="dailyGoal"]').fill("150");
    await updatedGoals.locator('input[name="monthlyGoal"]').fill("4500");
    await updatedGoals.locator('input[name="contributionPct"]').fill("20");
    await updatedGoals.getByRole("button").click();
    await expectUrl("/cash/plan", { month, saved: "1" });
    expect((await db.query(
      'SELECT "dailyGoal"::text, "monthlyGoal"::text, "contributionPct"::text FROM "MonthlyPlan" WHERE "storeId" = $1 AND month = $2',
      [storeId, month],
    )).rows).toEqual([{ dailyGoal: "150.00", monthlyGoal: "4500.00", contributionPct: "20.00" }]);
    await expect(page.getByText(/500\.00 TL/)).toHaveCount(1);

    await page.goto(`/cash/plan?month=${month}`);
    const invalidGoals = page.locator("form").filter({ has: page.locator('input[name="mode"][value="goals"]') });
    await invalidGoals.locator('input[name="contributionPct"]').fill("101");
    await invalidGoals.getByRole("button").click();
    await expectUrl("/cash/plan", { month, error: "1" });
    expect((await db.query('SELECT "contributionPct"::text FROM "MonthlyPlan" WHERE "storeId" = $1 AND month = $2', [storeId, month])).rows)
      .toEqual([{ contributionPct: "20.00" }]);

    await page.goto(`/cash/plan?month=${month}`);
    const foreignBudget = budgetForm(rentId);
    await submitMutatedForm(foreignBudget, { categoryId: foreignCategoryId, amount: "999" });
    await expectUrl("/cash/plan", { month, error: "1" });
    expect((await db.query('SELECT count(*)::int AS count FROM "ExpenseBudget" WHERE "storeId" = $1 AND "categoryId" = $2', [storeId, foreignCategoryId])).rows)
      .toEqual([{ count: 0 }]);
    expect((await db.query('SELECT amount::text FROM "ExpenseBudget" WHERE "storeId"=$1 AND month=$2 AND "categoryId"=$3', [storeId, month, rentId])).rows)
      .toEqual([{ amount: "100.00" }]);

    await page.goto(`/cash/plan?month=${month}`);
    const updatedRentBudget = budgetForm(rentId);
    await updatedRentBudget.locator('input[name="amount"]').fill("120");
    await updatedRentBudget.locator('input[name="fixed"]').uncheck();
    await updatedRentBudget.locator('input[name="recurring"]').check();
    await updatedRentBudget.getByRole("button").click();
    await expectUrl("/cash/plan", { month, saved: "1" });
    expect((await db.query('SELECT amount::text, fixed, recurring FROM "ExpenseBudget" WHERE "storeId" = $1 AND month = $2 AND "categoryId" = $3', [storeId, month, rentId])).rows)
      .toEqual([{ amount: "120.00", fixed: false, recurring: true }]);

    await page.goto(`/cash/plan?month=${month}`);
    await planSummary("170.00", "48.00");
    // Construct both Istanbul midnights separately. Adding one calendar month
    // to a UTC instant on the previous civil day loses the last day in some months.
    // Prisma stores this timestamp without a timezone as UTC.
    const financialTotals = (await db.query(
      'SELECT (SELECT COALESCE(SUM(amount), 0)::text FROM "ExpenseBudget" WHERE "storeId" = $1 AND month = $4) AS planned, (SELECT COALESCE(SUM(amount), 0)::text FROM "Expense" WHERE "storeId" = $1 AND "createdAt" >= (make_timestamptz($2, $3, 1, 0, 0, 0, \'Europe/Istanbul\') AT TIME ZONE \'UTC\') AND "createdAt" < (make_timestamptz($5, $6, 1, 0, 0, 0, \'Europe/Istanbul\') AT TIME ZONE \'UTC\')) AS spent',
      [storeId, year, monthNumber, month, nextYear, nextMonthNumber],
    )).rows[0];
    expect(financialTotals).toEqual({ planned: "170.00", spent: "48.00" });
    expect({
      planned: financialTotals.planned,
      spent: financialTotals.spent,
      remaining: (Number(financialTotals.planned) - Number(financialTotals.spent)).toFixed(2),
    }).toEqual({ planned: "170.00", spent: "48.00", remaining: "122.00" });
    await expect(budgetForm(rentId)).toContainText("30.50 TL");
    await expect(budgetForm(marketingId)).toContainText("17.50 TL");
    await expect(page.locator('main[data-ui-page="business"] > [role="alert"]')).toHaveCount(0);

    const overBudgetForm = budgetForm(marketingId);
    await overBudgetForm.locator('input[name="amount"]').fill("5");
    await overBudgetForm.getByRole("button").click();
    await expectUrl("/cash/plan", { month, saved: "1" });
    await expect(budgetForm(marketingId).getByRole("alert")).toHaveText("Bütçe aşıldı");
    await expect(page.locator('main[data-ui-page="business"] > [role="alert"]')).toHaveCount(0);
    await budgetForm(rentId).locator('input[name="amount"]').fill("10");
    await budgetForm(rentId).getByRole("button").click();
    await expect(page.locator('main[data-ui-page="business"] > [role="alert"]')).toHaveText("Bütçe 33.00 TL aşıldı.");
    await budgetForm(rentId).locator('input[name="amount"]').fill("120");
    await budgetForm(rentId).getByRole("button").click();
    await page.goto(`/cash/plan?month=${month}`);
    const restoredMarketingBudget = budgetForm(marketingId);
    await restoredMarketingBudget.locator('input[name="amount"]').fill("50");
    await restoredMarketingBudget.getByRole("button").click();
    await expectUrl("/cash/plan", { month, saved: "1" });
    await expect(page.locator('main[data-ui-page="business"] > [role="alert"]')).toHaveCount(0);

    const categoryFilter = page.locator('select[name="category"]');
    await categoryFilter.selectOption(rentId);
    await categoryFilter.locator("xpath=..").getByRole("button").click();
    await expectUrl("/cash/plan", { month, category: rentId });
    await expect(page.locator("#expense-history").locator("xpath=..")).toContainText("Rent transfer");
    await expect(page.locator("#expense-history").locator("xpath=..").getByText("Marketing card")).toHaveCount(0);

    await page.goto(`/cash/plan?month=${month}`);
    const monthFilter = page.locator("form").filter({
      has: page.locator('input[type="month"][name="month"]'),
    });
    await monthFilter.locator('input[type="month"]').fill(previousMonth);
    await monthFilter.getByRole("button").click();
    await expectUrl("/cash/plan", { month: previousMonth });
    await expect(page.locator("dl").first().locator("dd").first()).toHaveText(/Tan/);
    await expect(page.locator("dl").first().locator("dd").nth(1)).toHaveText("0.00 TL");
    await expect(page.locator("#expense-history").locator("xpath=..").getByText(/Se/)).toBeVisible();

    await page.goto(`/cash/plan?month=${month}&category=${foreignCategoryId}`);
    await expect(page.locator("#expense-history").locator("xpath=..").getByText(/Se/)).toBeVisible();
    await expect(page.getByText("Foreign category")).toHaveCount(0);

    await page.goto(`/cash/plan?month=${nextMonth}`);
    await expect(budgetForm(rentId)).toContainText(/nceki aydan taslak/);
    await expect(budgetForm(rentId).locator('input[name="amount"]')).toHaveValue("120");
  } finally {
    await db.end();
  }
});
