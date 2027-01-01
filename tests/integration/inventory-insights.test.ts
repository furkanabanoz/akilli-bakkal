import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prisma } from "@/lib/prisma";
import { getInventoryInsights } from "@/lib/inventory-insights-query";

const now = new Date("2026-12-18T00:30:00Z");
const opening = new Date("2026-09-01T00:00:00Z");
async function fixture() {
  const store = await prisma.store.create({ data: { name: `Insight ${randomUUID()}`, createdAt: opening } });
  const user = await prisma.user.create({ data: { storeId: store.id, name: "Synthetic owner", email: `${randomUUID()}@insight.invalid`, passwordHash: "test-only", role: "OWNER" } });
  const product = await prisma.product.create({ data: { storeId: store.id, name: "Stock insight item", salePrice: "10", unit: "KG", createdAt: opening, inventory: { create: { storeId: store.id, quantity: "5" } } } });
  return { store, user, product };
}
async function sale(data: Awaited<ReturnType<typeof fixture>>, date: string, quantity: string, status: "COMPLETED" | "VOIDED" = "COMPLETED") {
  return prisma.sale.create({ data: { storeId: data.store.id, userId: data.user.id, paymentMethod: "CASH", total: "10", createdAt: new Date(date), status,
    items: { create: { productId: data.product.id, productName: data.product.name, unit: "KG", quantity, unitPrice: "10", lineTotal: "10" } } }, include: { items: true } });
}
afterAll(async () => { await prisma.$disconnect(); });

describe("PostgreSQL inventory insights", () => {
  it("uses Istanbul midnight, excludes void/future sales, nets returns and keeps stores isolated without writes", async () => {
    const data = await fixture(), other = await fixture();
    await sale(data, "2026-09-01T00:00:00Z", "1");
    await sale(data, "2026-10-01T12:00:00Z", "6");
    await sale(data, "2026-11-01T12:00:00Z", "5");
    await sale(data, "2026-12-01T12:00:00Z", "4");
    await sale(data, "2026-12-11T20:59:59Z", "2");
    const current = await sale(data, "2026-12-11T21:00:00Z", "3");
    await sale(data, "2026-12-15T12:00:00Z", "99", "VOIDED");
    await sale(data, "2027-01-01T12:00:00Z", "999");
    await sale(other, "2026-12-12T12:00:00Z", "888");
    await prisma.saleReturn.create({ data: { storeId: data.store.id, userId: data.user.id, saleId: current.id, type: "RETURN", method: "CASH", total: "10", createdAt: new Date("2026-12-15T12:00:00Z"),
      items: { create: { saleItemId: current.items[0].id, productName: data.product.name, quantity: "1", lineTotal: "10" } } } });
    const result = await getInventoryInsights(prisma, data.store.id, { page: 1 }, now);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].sales).toMatchObject({ sold7: "2.000", sold30: "8.000", sold60: "13.000", sold90: "19.000", invalid: false });
    expect(result.rows[0].insight).toMatchObject({ daily30: "0.266667", coverDays: "18.8", inventoryValue: null, recommendedQuantity: null });
    expect((await prisma.inventory.findUniqueOrThrow({ where: { productId: data.product.id } })).quantity.toString()).toBe("5");
    expect(await prisma.stockMovement.count({ where: { storeId: data.store.id } })).toBe(0);
    expect(await prisma.journalEntry.count({ where: { storeId: data.store.id } })).toBe(0);
  });

  it("paginates 50 rows, reports dormant stock only with history and flags corrupt returns", async () => {
    const data = await fixture();
    await sale(data, "2026-09-01T00:00:00Z", "1");
    for (let index = 0; index < 51; index++) await prisma.product.create({ data: { storeId: data.store.id, name: `Bulk ${String(index).padStart(2, "0")}`, salePrice: "1", createdAt: opening, inventory: { create: { storeId: data.store.id, quantity: "1", averageCost: "0.5", inventoryValue: "0.5" } } } });
    const first = await getInventoryInsights(prisma, data.store.id, { page: 1, q: "Bulk" }, now);
    const second = await getInventoryInsights(prisma, data.store.id, { page: 2, q: "Bulk" }, now);
    expect(first.rows).toHaveLength(50); expect(first.hasNext).toBe(true);
    expect(second.rows).toHaveLength(1); expect(second.hasNext).toBe(false);
    expect(first.rows[0].insight).toMatchObject({ dormantDays: 90, inventoryValue: "0.5", coverDays: null });
    const recent = await sale(data, "2026-12-15T12:00:00Z", "1");
    await prisma.saleReturn.create({ data: { storeId: data.store.id, userId: data.user.id, saleId: recent.id, type: "RETURN", method: "CASH", total: "10", createdAt: new Date("2026-12-16T12:00:00Z"),
      items: { create: { saleItemId: recent.items[0].id, productName: data.product.name, quantity: "2", lineTotal: "10" } } } });
    const inconsistent = await getInventoryInsights(prisma, data.store.id, { page: 1, q: data.product.name }, now);
    expect(inconsistent.rows[0].sales.invalid).toBe(true); expect(inconsistent.rows[0].insight).toBeNull();
  });
});


describe("PostgreSQL assistant demand", () => {
  async function setup() {
    const data = await fixture();
    const { getProductDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );

    async function movement(
      date: string, before: string, after: string, delta: string
    ) {
      await prisma.stockMovement.create({
        data: {
          storeId: data.store.id,
          productId: data.product.id,
          userId: data.user.id,
          type: "ADJUSTMENT",
          createdAt: new Date(date),
          stockBefore: before,
          stockAfter: after,
          quantityChange: delta,
        },
      });
    }

    await movement("2026-09-10T12:00:00Z", "0", "5", "5");

    async function result() {
      return getProductDemand(data.store.id, data.product.id, now);
    }

    return { data, movement, result, getProductDemand };
  }

  // Steady sales plus matching adjustments keep physical on-hand quantity
  // at five throughout the 90-day window without fabricating stock coverage.
  async function seedReliableDemand(f: Awaited<ReturnType<typeof setup>>) {
    for (let days = 90; days >= 1; days--) {
      const date = new Date(Date.UTC(2026, 11, 18 - days, 12)).toISOString();
      await sale(f.data, date, "1");
      await f.movement(date, "5", "4", "-1");
      await f.movement(new Date(+new Date(date) + 3600000).toISOString(), "4", "5", "1");
    }
  }

  it("forecasts during an incomplete business day", async () => {
    const f = await setup();
    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    const result = await f.result();
    expect(result?.covered).toBe(90);
    expect(result?.observed).toBe(90);
    expect(result?.forecast).not.toBeNull();
    expect(result?.forecast?.validation.observed).toBe("2.000");
  });

  it("excludes days affected by stockouts", async () => {
    const f = await setup();
    await f.movement("2026-12-10T12:00:00Z", "5", "0", "-5");
    await f.movement("2026-12-12T12:00:00Z", "0", "5", "5");
    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    const result = await f.result();
    expect(result?.covered).toBe(87);
    expect(result?.forecast).not.toBeNull();
  });

  it("uses daily ledger summaries for products with more than 12,000 movements", async () => {
    const f = await setup();
    const { store, product, user } = f.data;
    await prisma.$executeRaw`
      INSERT INTO "StockMovement" (
        id, "storeId", "productId", "userId", type, "createdAt",
        "stockBefore", "stockAfter", "quantityChange"
      )
      SELECT CONCAT(${product.id}::text, '-traffic-', i), ${store.id}, ${product.id}, ${user.id},
        'ADJUSTMENT', TIMESTAMP '2026-12-10 12:00:00' + i * INTERVAL '1 millisecond',
        CASE WHEN i % 2 = 1 THEN 5 ELSE 0 END,
        CASE WHEN i % 2 = 1 THEN 0 ELSE 5 END,
        CASE WHEN i % 2 = 1 THEN -5 ELSE 5 END
      FROM generate_series(1, 12002) AS traffic(i)
    `;
    await sale(f.data, "2026-12-15T12:00:00Z", "2");

    expect(await f.result()).toMatchObject({
      integrity: "VERIFIED",
      covered: 89,
      forecast: { validation: { observed: "2.000" } },
    });
  });

  it("nets returns and excludes voided sales", async () => {
    const f = await setup();
    const original = await sale(f.data, "2026-12-15T12:00:00Z", "3");
    await sale(f.data, "2026-12-16T12:00:00Z", "99", "VOIDED");

    await prisma.saleReturn.create({
      data: {
        storeId: f.data.store.id,
        userId: f.data.user.id,
        saleId: original.id,
        type: "RETURN",
        method: "CASH",
        total: "10",
        createdAt: new Date("2026-12-16T15:00:00Z"),
        items: {
          create: {
            saleItemId: original.items[0].id,
            productName: f.data.product.name,
            quantity: "1",
            lineTotal: "10",
          },
        },
      },
    });

    expect((await f.result())?.forecast?.validation.observed)
      .toBe("2.000");
  });

  it("excludes today's sales but validates today's stock movements", async () => {
    const f = await setup();
    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    const baseline = await f.result();

    await sale(f.data, "2026-12-17T22:00:00Z", "1");
    await f.movement("2026-12-17T22:00:00Z", "5", "4", "-1");

    await prisma.inventory.update({
      where: { productId: f.data.product.id },
      data: { quantity: "4" },
    });

    expect((await f.result())?.forecast).toEqual(baseline?.forecast);
  });

  it("rejects products belonging to another store", async () => {
    const f = await setup();
    const other = await fixture();
    expect(await f.getProductDemand(
      other.store.id, f.data.product.id, now
    )).toBeNull();
  });

  it("matches individual results in a multi-product batch", async () => {
    const f = await setup();
    const second = await prisma.product.create({
      data: {
        storeId: f.data.store.id,
        name: "Second demand product",
        salePrice: "10",
        unit: "KG",
        createdAt: opening,
        inventory: {
          create: { storeId: f.data.store.id, quantity: "5" },
        },
      },
    });

    const anchor = await prisma.stockMovement.findFirstOrThrow({
      where: { productId: f.data.product.id },
    });

    await prisma.stockMovement.create({
      data: {
        storeId: f.data.store.id,
        productId: second.id,
        type: anchor.type,
        createdAt: anchor.createdAt,
        stockBefore: "0",
        stockAfter: "5",
        quantityChange: "5",
      },
    });

    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    await sale(
      { ...f.data, product: second },
      "2026-12-15T12:00:00Z", "4"
    );

    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );

    const results = await getProductsDemand(
      f.data.store.id,
      [f.data.product.id, second.id, second.id],
      now,
    );

    expect(results.size).toBe(2);
    expect(results.get(f.data.product.id)).toEqual(await f.result());
    expect(results.get(second.id)).toEqual(
      await f.getProductDemand(f.data.store.id, second.id, now)
    );
    expect(results.get(f.data.product.id)?.forecast?.validation.observed)
      .toBe("2.000");
    expect(results.get(second.id)?.forecast?.validation.observed)
      .toBe("4.000");
  });

  it("isolates foreign and unknown products in a batch", async () => {
    const f = await setup();
    const other = await setup();
    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );

    const results = await getProductsDemand(
      f.data.store.id,
      [f.data.product.id, other.data.product.id, "missing-product"],
      now,
    );

    expect([...results.keys()]).toEqual([f.data.product.id]);
  });

  it("rejects an oversized batch", async () => {
    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );

    await expect(getProductsDemand(
      "synthetic-store",
      Array.from({ length: 51 }, (_, i) => `product-${i}`),
      now,
    )).rejects.toThrow("INVALID_DEMAND_BATCH");
  });

  it("handles an empty batch", async () => {
    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );
    expect((await getProductsDemand("synthetic-store", [], now)).size)
      .toBe(0);
  });

  async function integrityOf(data: Awaited<ReturnType<typeof fixture>>) {
    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );
    const results = await getProductsDemand(
      data.store.id, [data.product.id], now
    );
    return results.get(data.product.id)?.integrity;
  }

  it("classifies missing movement history as insufficient", async () => {
    const data = await fixture();
    await sale(data, "2026-12-15T12:00:00Z", "2");
    expect(await integrityOf(data)).toBe("INSUFFICIENT");
  });

  it("classifies a valid stock chain as verified", async () => {
    const f = await setup();
    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    expect(await integrityOf(f.data)).toBe("VERIFIED");
  });

  it("classifies inconsistent stock chains as invalid", async () => {
    const f = await setup();
    await f.movement("2026-12-15T12:00:00Z", "6", "5", "-1");
    expect(await integrityOf(f.data)).toBe("INVALID");
  });

  it("rejects negative inventory without movement history", async () => {
    const data = await fixture();
    await prisma.inventory.update({
      where: { productId: data.product.id },
      data: { quantity: "-1" },
    });
    expect(await integrityOf(data)).toBe("INVALID");
  });

  it("rejects excessive returns even without movement history", async () => {
    const data = await fixture();
    const original = await sale(data, "2026-12-15T12:00:00Z", "1");

    await prisma.saleReturn.create({
      data: {
        storeId: data.store.id,
        userId: data.user.id,
        saleId: original.id,
        type: "RETURN",
        method: "CASH",
        total: "20",
        createdAt: new Date("2026-12-16T12:00:00Z"),
        items: {
          create: {
            saleItemId: original.items[0].id,
            productName: data.product.name,
            quantity: "2",
            lineTotal: "20",
          },
        },
      },
    });

    expect(await integrityOf(data)).toBe("INVALID");
  });

  it("rejects incompatible units in current-day sales", async () => {
    const f = await setup();
    const current = await sale(
      f.data, "2026-12-17T22:00:00Z", "1"
    );

    await prisma.saleItem.update({
      where: { id: current.items[0].id },
      data: { unit: "PIECE" },
    });

    expect(await integrityOf(f.data)).toBe("INVALID");
  });

  async function resolveDecision(
    data: Awaited<ReturnType<typeof fixture>>,
    changeStock = false,
  ) {
    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );
    const { resolveProductDecision } = await import(
      "@/lib/smart-assistant/product-decision"
    );
    const policy = { leadTimeDays: 7, safetyStock: "10" };
    const batch = await getInventoryInsights(
      prisma, data.store.id, { page: 1, ...policy }, now
    );

    if (changeStock) {
      await prisma.inventory.update({
        where: { productId: data.product.id },
        data: { quantity: "4" },
      });
    }

    const demands = await getProductsDemand(
      data.store.id, [data.product.id], now
    );

    return resolveProductDecision(
      batch.rows[0],
      demands.get(data.product.id) ?? null,
      policy,
    );
  }

  it("uses verified demand for shared product decisions", async () => {
    const f = await setup();
    await seedReliableDemand(f);
    const result = await resolveDecision(f.data);
    expect(result.source.source).toBe("STOCK_ADJUSTED");
    expect(result.consistent).toBe(true);
    expect(result.purchaseQuantity).not.toBeNull();
  });

  it("keeps verified but weak demand visible without recommending a purchase", async () => {
    const f = await setup();
    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    expect((await f.result())?.forecast?.evidence.quality).toBe("LOW");
    const result = await resolveDecision(f.data);
    expect(result.consistent).toBe(true);
    expect(result.source.source).toBe("UNAVAILABLE");
    expect(result.purchaseQuantity).toBeNull();
  });

  it("uses labeled recorded demand with missing movement history", async () => {
    const data = await fixture();
    await sale(data, "2026-09-01T00:00:00Z", "1");
    await sale(data, "2026-12-15T12:00:00Z", "30");
    const result = await resolveDecision(data);
    expect(result.source.source).toBe("RECORDED_SALES");
    expect(result.source.confidence).toBe("LOW");
    expect(result.source.daily).toBe("1");
    expect(result.purchaseQuantity).toBe("12");
  });

  it("blocks purchasing when stock history is inconsistent", async () => {
    const f = await setup();
    await sale(f.data, "2026-09-01T00:00:00Z", "1");
    await sale(f.data, "2026-12-15T12:00:00Z", "30");
    await f.movement("2026-12-15T12:00:00Z", "6", "5", "-1");
    const result = await resolveDecision(f.data);
    expect(result.source.source).toBe("UNAVAILABLE");
    expect(result.purchaseQuantity).toBeNull();
  });

  it("blocks decisions when inventory snapshots disagree", async () => {
    const f = await setup();
    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    const result = await resolveDecision(f.data, true);
    expect(result.consistent).toBe(false);
    expect(result.purchaseQuantity).toBeNull();
  });

  it("blocks fallback when known stockouts leave insufficient coverage", async () => {
    const f = await setup();
    await f.movement("2026-09-20T12:00:00Z", "5", "0", "-5");

    await prisma.inventory.update({
      where: { productId: f.data.product.id },
      data: { quantity: "0" },
    });

    await sale(f.data, "2026-09-01T00:00:00Z", "1");
    await sale(f.data, "2026-09-19T12:00:00Z", "2");

    expect(await integrityOf(f.data)).toBe("INSUFFICIENT");
    const result = await resolveDecision(f.data);
    expect(result.source.source).toBe("UNAVAILABLE");
    expect(result.purchaseQuantity).toBeNull();
  });

  it("rejects a mathematically inconsistent opening anchor", async () => {
    const f = await setup();

    await prisma.stockMovement.updateMany({
      where: { productId: f.data.product.id },
      data: { quantityChange: "4" },
    });

    expect(await integrityOf(f.data)).toBe("INVALID");
    expect((await resolveDecision(f.data)).purchaseQuantity).toBeNull();
  });

  it("rejects missing inventory even without movement history", async () => {
    const data = await fixture();

    await prisma.inventory.delete({
      where: { productId: data.product.id },
    });

    expect(await integrityOf(data)).toBe("INVALID");
  });

  it("rejects returns linked to the wrong sale document", async () => {
    const data = await fixture();
    const first = await sale(data, "2026-12-14T12:00:00Z", "5");
    const second = await sale(data, "2026-12-15T12:00:00Z", "5");

    await prisma.saleReturn.create({
      data: {
        storeId: data.store.id,
        userId: data.user.id,
        saleId: second.id,
        type: "RETURN",
        method: "CASH",
        total: "10",
        createdAt: new Date("2026-12-16T12:00:00Z"),
        items: {
          create: {
            saleItemId: first.items[0].id,
            productName: data.product.name,
            quantity: "1",
            lineTotal: "10",
          },
        },
      },
    });

    expect(await integrityOf(data)).toBe("INVALID");
  });

  it("preserves a consistent snapshot during concurrent inventory changes", async () => {
    const f = await setup();
    await seedReliableDemand(f);

    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );
    const { resolveProductDecision } = await import(
      "@/lib/smart-assistant/product-decision"
    );

    const policy = { leadTimeDays: 7, safetyStock: "10" };

    await prisma.$transaction(async tx => {
      const batch = await getInventoryInsights(
        tx, f.data.store.id, { page: 1, ...policy }, now,
      );

      expect(batch.rows[0].product.inventory?.quantity.toString())
        .toBe("5");

      await prisma.inventory.update({
        where: { productId: f.data.product.id },
        data: { quantity: "4" },
      });

      const demands = await getProductsDemand(
        f.data.store.id, [f.data.product.id], now, tx,
      );

      const demand = demands.get(f.data.product.id) ?? null;

      expect(demand?.product.inventory?.quantity.toString())
        .toBe("5");

      const result = resolveProductDecision(
        batch.rows[0], demand, policy,
      );

      expect(result.consistent).toBe(true);
      expect(result.source.source).toBe("STOCK_ADJUSTED");
      expect(result.purchaseQuantity).not.toBeNull();
    }, { isolationLevel: "RepeatableRead" });

    expect(await integrityOf(f.data)).toBe("INVALID");
  });

  it("keeps catalog and purchasing decisions consistent", async () => {
    const f = await setup();
    await seedReliableDemand(f);

    const { reviewCatalog } = await import(
      "@/lib/smart-assistant/catalog"
    );
    const { planCriticalPurchases } = await import(
      "@/lib/smart-assistant/purchasing"
    );

    const policy = { leadTimeDays: 7, safetyStock: "10" };

    const catalog = await reviewCatalog(
      f.data.store.id, 1, "", policy, now,
    );

    const row = catalog.rows.find(
      row => row.product.id === f.data.product.id,
    );

    expect(row).toBeDefined();
    expect(row?.demandSource.source).toBe("STOCK_ADJUSTED");
    expect(row?.purchaseQuantity).not.toBeNull();

    type LowStock = Parameters<typeof planCriticalPurchases>[1];

    const selected = [{
      product: { id: f.data.product.id },
    }] as LowStock;

    const purchase = await planCriticalPurchases(
      f.data.store.id, selected, policy, null, now,
    );

    const planned = purchase.rows.find(
      row => row.product.id === f.data.product.id,
    );

    expect(planned).toBeDefined();
    expect(planned?.demandSource).toEqual(row?.demandSource);
    expect(planned?.purchaseQuantity).toBe(row?.purchaseQuantity);
    expect(planned?.stockDecision?.critical).toBe(row?.critical);

    expect(purchase.plan?.lines.find(
      line => line.productId === f.data.product.id,
    )?.quantity).toBe(row?.purchaseQuantity);
  });

  it("includes stock movements exactly at the analysis timestamp", async () => {
    const f = await setup();
    await seedReliableDemand(f);
    await f.movement(now.toISOString(), "5", "4", "-1");

    await prisma.inventory.update({
      where: { productId: f.data.product.id },
      data: { quantity: "4" },
    });

    expect(await integrityOf(f.data)).toBe("VERIFIED");
    expect((await resolveDecision(f.data)).purchaseQuantity)
      .not.toBeNull();
  });

  it("preserves completed-day coverage at Istanbul midnight", async () => {
    const f = await setup();
    const midnight = new Date("2026-12-17T21:00:00Z");
    await sale(f.data, "2026-12-15T12:00:00Z", "2");
    await f.movement(midnight.toISOString(), "5", "4", "-1");

    await prisma.inventory.update({
      where: { productId: f.data.product.id },
      data: { quantity: "4" },
    });

    const { getProductsDemand } = await import(
      "@/lib/smart-assistant/demand-query"
    );

    const result = (await getProductsDemand(
      f.data.store.id, [f.data.product.id], midnight,
    )).get(f.data.product.id);

    expect(result?.integrity).toBe("VERIFIED");
    expect(result?.covered).toBe(90);
    expect(result?.forecast).not.toBeNull();
  });

  it("measures catalog demand in a 20000-product store", async () => {
    const f = await setup();
    await seedReliableDemand(f);

    for (let offset = 0; offset < 19999; offset += 1000) {
      await prisma.product.createMany({
        data: Array.from({
          length: Math.min(1000, 19999 - offset),
        }, (_, index) => ({
          storeId: f.data.store.id,
          name: `Bulk performance ${offset + index}`,
          salePrice: "10",
          createdAt: opening,
        })),
      });
    }

    const { reviewCatalog } = await import(
      "@/lib/smart-assistant/catalog"
    );

    const policy = { leadTimeDays: 7, safetyStock: "10" };
    const samples: number[] = [];

    for (let index = 0; index < 21; index++) {
      const start = performance.now();

      const result = await reviewCatalog(
        f.data.store.id, 1, f.data.product.name, policy, now,
      );

      const elapsed = performance.now() - start;

      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].demandSource.source)
        .toBe("STOCK_ADJUSTED");
      expect(result.rows[0].purchaseQuantity).not.toBeNull();

      if (index > 0) samples.push(elapsed);
    }

    samples.sort((a, b) => a - b);

    console.log("ASSISTANT_CATALOG_LOAD", JSON.stringify({
      products: 20000,
      samples: samples.length,
      p50Ms: Number(samples[9].toFixed(2)),
      p95Ms: Number(samples[18].toFixed(2)),
      maxMs: Number(samples[19].toFixed(2)),
    }));
  }, 60000);

  it("rejects inconsistent movement chains", async () => {
    const f = await setup();
    await f.movement("2026-12-15T12:00:00Z", "6", "5", "-1");
    expect(await f.result()).toBeNull();
  });
});
