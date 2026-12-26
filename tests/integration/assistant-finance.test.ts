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


it("PostgreSQL FIN03 partial supplier reconciliation preserves safe dates", async () => {
  const { reviewSupplierObligations } = await import("@/lib/smart-assistant/supplier-due");
  const { randomUUID } = await import("node:crypto");
  const store = await prisma.store.create({ data: { name: "FIN03 synthetic" } });
  const user = await prisma.user.create({ data: { storeId: store.id, name: "Owner", email: `${randomUUID()}@test.invalid`, passwordHash: "test-only", role: "OWNER" } });
  const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Partial", balance: 150 } });
  const purchase = await prisma.purchase.create({ data: { storeId: store.id, supplierId: supplier.id, userId: user.id, total: 100, dueDate: new Date("2026-12-28T00:00:00Z") } });
  await prisma.supplierLedgerEntry.createMany({ data: [
    { storeId: store.id, supplierId: supplier.id, purchaseId: purchase.id, type: "PURCHASE", amount: 100, balanceAfter: 100 },
    { storeId: store.id, supplierId: supplier.id, type: "OPENING", amount: 50, balanceAfter: 150 },
  ] });
  const read = async () => (await reviewSupplierObligations(store.id, new Date("2026-12-25T12:00:00Z"), false)).accounts[0];
  let row = await read();
  expect(row.consistent).toBe(false);
  expect(row.reconciliationVerified).toBe(true);
  expect(row.due.toString()).toBe("100");
  expect(row.unreconciled.toString()).toBe("50");
  await prisma.supplierLedgerEntry.create({ data: { storeId: store.id, supplierId: supplier.id, type: "PAYMENT", amount: -30, balanceAfter: 120 } });
  await prisma.supplier.update({ where: { id: supplier.id }, data: { balance: 120 } });
  row = await read();
  expect(row.documentedDue.toString()).toBe("100");
  expect(row.due.toString()).toBe("70");
  expect(row.unreconciled.toString()).toBe("50");
  await prisma.supplier.update({ where: { id: supplier.id }, data: { balance: 119 } });
  row = await read();
  expect(row.reconciliationVerified).toBe(false);
  expect(row.due.toString()).toBe("0");
  expect(row.schedule).toEqual([]);
});

it("PostgreSQL FIN04 supplier display limit never truncates obligations or share denominator", async () => {
  const { reviewSupplierObligations } = await import("@/lib/smart-assistant/supplier-due");
  const { randomUUID } = await import("node:crypto");
  const store = await prisma.store.create({ data: { name: "FIN04 synthetic" } });
  const user = await prisma.user.create({ data: { storeId: store.id, name: "Owner", email: `${randomUUID()}@test.invalid`, passwordHash: "test-only", role: "OWNER" } });
  for (let i = 0; i < 12; i++) {
    const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: `Supplier ${i}`, balance: 100 } });
    const purchase = await prisma.purchase.create({ data: { storeId: store.id, supplierId: supplier.id, userId: user.id, total: 100, createdAt: new Date("2026-12-10T12:00:00Z"), dueDate: new Date("2026-12-28T00:00:00Z") } });
    await prisma.supplierLedgerEntry.create({ data: { storeId: store.id, supplierId: supplier.id, purchaseId: purchase.id, type: "PURCHASE", amount: 100, balanceAfter: 100 } });
  }
  const now = new Date("2026-12-25T12:00:00Z");
  const result = await reviewSupplierObligations(store.id, now);
  expect(result.accounts).toHaveLength(12);
  expect(result.limited).toBe(false);
  expect(result.accounts.every(row => row.consistent && row.due.eq(100))).toBe(true);
  expect(result.volume).toHaveLength(10);
  expect(result.volume.every(row => row.share.toFixed(2) === "8.33")).toBe(true);
  const { getOperatingLiquidity } = await import("@/lib/smart-assistant/finance");
  const liquidity = await getOperatingLiquidity(store.id, now, "2000", false, false, { payables: result });
  expect(liquidity.horizons[0].outgoing.toString()).toBe("1200");
  expect(liquidity.incomplete).toBe(false);
});
