ALTER TABLE "SmartAssistantSettings"
  ADD COLUMN "orderBudget" DECIMAL(12,2),
  ADD COLUMN "cashReserve" DECIMAL(12,2),
  ADD CONSTRAINT "SmartAssistantSettings_orderBudget_nonnegative" CHECK ("orderBudget" >= 0),
  ADD CONSTRAINT "SmartAssistantSettings_cashReserve_nonnegative" CHECK ("cashReserve" >= 0);
