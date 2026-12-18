CREATE TABLE "MonthlyPlan" (
  "storeId" TEXT NOT NULL REFERENCES "Store"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  month TEXT NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  "dailyGoal" DECIMAL(12,2) CHECK ("dailyGoal" > 0),
  "monthlyGoal" DECIMAL(12,2) CHECK ("monthlyGoal" > 0),
  "contributionPct" DECIMAL(5,2) CHECK ("contributionPct" > 0 AND "contributionPct" <= 100),
  PRIMARY KEY ("storeId",month)
);
CREATE TABLE "ExpenseBudget" (
  "storeId" TEXT NOT NULL, month TEXT NOT NULL,
  "categoryId" TEXT NOT NULL REFERENCES "ExpenseCategory"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  amount DECIMAL(12,2) NOT NULL CHECK (amount >= 0),
  fixed BOOLEAN NOT NULL, recurring BOOLEAN NOT NULL,
  PRIMARY KEY ("storeId", month, "categoryId"),
  FOREIGN KEY ("storeId", month) REFERENCES "MonthlyPlan"("storeId",month) ON UPDATE CASCADE ON DELETE RESTRICT
);
