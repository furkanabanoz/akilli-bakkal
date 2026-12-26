import { afterAll, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { prisma } from "@/lib/prisma";
import { reviewOverdueCustomers } from "@/lib/smart-assistant/finance";
import { getAssistantSnapshot } from "@/lib/smart-assistant/engine";

afterAll(async () => { await prisma.$disconnect(); });

it("PostgreSQL assistant receivables include paged ledger movements and stay store scoped", async () => {
  const [store, sibling] = await Promise.all([
    prisma.store.create({ data: { name: "Synthetic ageing store" } }),
    prisma.store.create({ data: { name: "Synthetic sibling store" } }),
  ]);
  const customer = await prisma.customer.create({ data: { storeId: store.id, name: "Large ledger", balance: 502 } });
  const siblingCustomer = await prisma.customer.create({ data: { storeId: sibling.id, name: "Sibling ledger", balance: 2 } });
  const dueOn = new Date("2026-12-20T00:00:00Z");
  await prisma.customerLedgerEntry.createMany({
    data: [
      ...Array.from({ length: 502 }, (_, index) => ({
        customerId: customer.id, storeId: store.id, type: "CREDIT_SALE" as const, amount: 1,
        balanceAfter: index + 1, dueOn, createdAt: new Date(Date.UTC(2026, 11, 10, 0, 0, index)),
      })),
      { customerId: siblingCustomer.id, storeId: sibling.id, type: "CREDIT_SALE", amount: 2, balanceAfter: 2, dueOn },
    ],
  });
  const report = await reviewOverdueCustomers(store.id, new Date("2026-12-25T12:00:00Z"));
  expect(report.results.map(row => [row.id, row.overdue.toString()])).toEqual([[customer.id, "502"]]);
  expect(report.aging.days30.toString()).toBe("502");
  expect(report.schedule).toHaveLength(1);
  expect(report.schedule[0].remaining.toString()).toBe("502");
  const snapshot = await getAssistantSnapshot(store.id, "30", new Date("2026-12-25T12:00:00Z"),
    { supplierDetails: false, detailedLiquidity: true, receivables: true });
  expect(snapshot.trade.customers._sum.balance?.toString()).toBe("502");
  expect(snapshot.liquidity.horizons[0].incoming?.toString()).toBe("502");
  expect(snapshot.liquidity.payables).toBe(snapshot.data.suppliers);
});


it("PostgreSQL assistant financial reads retain the original snapshot after a concurrent committed update", async () => {
  const store = await prisma.store.create({ data: { name: "Snapshot isolation fixture" } });
  const customer = await prisma.customer.create({ data: { storeId: store.id, name: "Snapshot customer", balance: 10 } });
  await prisma.$transaction(async tx => {
    const before = await tx.customer.findUniqueOrThrow({ where: { id: customer.id } });
    expect(before.balance.toString()).toBe("10");
    await prisma.customer.update({ where: { id: customer.id }, data: { balance: 20 } });
    const { getTradeExposure } = await import("@/lib/smart-assistant/finance");
    const trade = await getTradeExposure(store.id, tx);
    expect(trade.customers._sum.balance?.toString()).toBe("10");
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
  const { getTradeExposure } = await import("@/lib/smart-assistant/finance");
  expect((await getTradeExposure(store.id)).customers._sum.balance?.toString()).toBe("20");
});
