import { expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { summarizeFinancialAbc } from "@/lib/smart-assistant/stock-capital";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

it("ranks positive active-product revenue and profit independently and preserves unknowns", () => {
  const activity = [
    { id: "one", revenue: "80", profit: null },
    { id: "two", revenue: "15", profit: "4" },
    { id: "three", revenue: "5", profit: "16" },
    { id: "return", revenue: "-11", profit: "-6" },
    { id: "zero", revenue: "0", profit: "0" },
    { id: "inactive", revenue: "200", profit: "100" },
  ].map(({ id, revenue, profit }) => ({
    id,
    revenue: new Prisma.Decimal(revenue),
    grossProfit: profit === null ? null : new Prisma.Decimal(profit),
  }));
  const result = summarizeFinancialAbc(["one", "two", "three", "return", "zero", "no-sales"], activity);
  const summary = (rows: typeof result.revenue) => rows.map(row => [
    row.bucket, row.products, row.value?.toString() ?? null,
  ]);
  expect(summary(result.revenue)).toEqual([
    ["A", 1, "80"], ["B", 1, "15"], ["C", 1, "5"],
    ["NEGATIVE", 1, "-11"], ["ZERO", 1, "0"], ["NO_ACTIVITY", 1, null],
  ]);
  expect(summary(result.grossProfit)).toEqual([
    ["A", 1, "16"], ["B", 1, "4"],
    ["NEGATIVE", 1, "-6"], ["ZERO", 1, "0"], ["UNKNOWN", 1, null], ["NO_ACTIVITY", 1, null],
  ]);
});
