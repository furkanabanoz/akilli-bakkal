import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import "./safety";
vi.mock("server-only", () => ({}));

import { prisma } from "@/lib/prisma";
import { loadDuplicatePurchaseReview } from "@/lib/purchase-duplicate-review";
import { PURCHASE_REVIEW_LIMIT } from "@/lib/purchase-review-range";

async function fixture() {
  const store = await prisma.store.create({ data: { name: randomUUID() } });
  const user = await prisma.user.create({ data: {
    storeId: store.id, name: "Review owner", email: randomUUID() + "@invoice-review.invalid",
    passwordHash: "test-only", role: "OWNER",
  } });
  const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Historical supplier" } });
  const other = await prisma.supplier.create({ data: { storeId: store.id, name: "Other supplier" } });
  async function buy(invoiceNumber: string | null, invoiceDate: string | null, supplierId = supplier.id, linked = false) {
    const purchase = await prisma.purchase.create({ data: {
      storeId: store.id, userId: user.id, supplierId, invoiceNumber,
      invoiceDate: invoiceDate === null ? null : new Date(invoiceDate), total: "10.00",
    } });
    if (linked) {
      const order = await prisma.procurementOrder.create({ data: {
        storeId: store.id, supplierId, reference: randomUUID(),
      } });
      await prisma.procurementReceipt.create({ data: { purchaseId: purchase.id, orderId: order.id } });
    }
  }
  return { store, user, supplier, other, buy };
}

describe("historical purchase duplicate review (real PostgreSQL)", () => {
  afterAll(() => prisma.$disconnect());

  it("uses literal case-insensitive invoice numbers, calendar dates and tenant/supplier scope, and excludes procurement-only groups", async () => {
    const own = await fixture(), foreign = await fixture();
    const day = "2024-12-29T00:00:00Z";
    const prev = "2024-12-28T21:00:00Z";
    const late = "2024-12-29T21:00:00Z";
    await own.buy("FAT%_01", day);
    await own.buy("fat%_01", day);
    await own.buy("Fat%_01", day, own.supplier.id, true);
    await own.buy("FATXX01", day); // % and _ must not match other documents.
    await own.buy("FAT%_01", day, own.other.id);
    await own.buy("FAT%_01", "2024-12-30T00:00:00Z");
    await own.buy("SIP-ONLY", day, own.supplier.id, true);
    await own.buy("sip-only", day, own.supplier.id, true);
    await own.buy(null, day);
    await own.buy(null, day);
    await own.buy("   ", day);
    await own.buy("   ", day);
    await own.buy("UNDATED", null);
    await own.buy("UNDATED", null);
    await own.buy("OUTSIDE", prev);
    await own.buy("outside", prev);
    await own.buy("LATE-DAY", late);
    await own.buy("late-day", late);
    await foreign.buy("FOREIGN", day);
    await foreign.buy("foreign", day);
    // A malformed legacy reference must not expose another tenant's supplier.
    await own.buy("FOREIGN-SUPPLIER", day, foreign.supplier.id);
    await own.buy("FOREIGN-SUPPLIER", day, foreign.supplier.id);

    const before = await prisma.purchase.count({ where: { storeId: own.store.id } });
    const review = await loadDuplicatePurchaseReview(own.store.id, "2024-12-29", "2024-12-29");
    expect(review.hasMore).toBe(false);
    expect(review.groups.map(group => ({
      supplierId: group.supplierId, supplierName: group.supplierName, date: group.invoiceDate,
      number: group.invoiceNumber.toLowerCase(), count: group.count, standalone: group.standalone, procurement: group.procurement,
    }))).toEqual([
      { supplierId: own.supplier.id, supplierName: own.supplier.name, date: "2024-12-29", number: "fat%_01", count: 3, standalone: 2, procurement: 1 },
      { supplierId: own.supplier.id, supplierName: own.supplier.name, date: "2024-12-29", number: "late-day", count: 2, standalone: 2, procurement: 0 },
    ]);
    expect(await prisma.purchase.count({ where: { storeId: own.store.id } })).toBe(before);
    await expect(loadDuplicatePurchaseReview(own.store.id, "2024-01-01", "2024-12-29")).rejects.toThrow("INVALID_PURCHASE_REVIEW_RANGE");
  });

  it("bounds returned groups and signals that narrowing the date range is necessary", async () => {
    const own = await fixture();
    await prisma.purchase.createMany({ data: Array.from({ length: (PURCHASE_REVIEW_LIMIT + 1) * 2 }, (_, i) => ({
      storeId: own.store.id, userId: own.user.id, supplierId: own.supplier.id,
      invoiceNumber: "DUP-" + String(Math.floor(i / 2)).padStart(3, "0"),
      invoiceDate: new Date("2024-12-29T00:00:00Z"), total: "10.00",
    })) });
    const result = await loadDuplicatePurchaseReview(own.store.id, "2024-12-29", "2024-12-29");
    expect(result.groups).toHaveLength(PURCHASE_REVIEW_LIMIT);
    expect(result.hasMore).toBe(true);
    expect(result.groups.every(group => group.count === 2 && group.standalone === 2 && group.procurement === 0)).toBe(true);
  });
});
