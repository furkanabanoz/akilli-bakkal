import { test, expect } from "@playwright/test";
import { build } from "esbuild";

test("atomic offline sales and stock reconciliation", async ({
  page,
  context,
}) => {
  const bundle = await build({
    entryPoints: ["tests/offline/browser-entry.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    globalName: "OfflineTest",
  });

  await context.route("http://localhost:3199/**", route =>
    route.fulfill({
      contentType: "text/html",
      body: "<html><body>Local Sales Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");

  await page.addScriptTag({
    content: bundle.outputFiles[0].text,
  });

  const result = await page.evaluate(async () => {
    const api = (window as unknown as { OfflineTest: typeof import("./browser-entry") }).OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");
    const now = new Date().toISOString();

    const catalog = {
      schemaVersion: 1,
      generatedAt: now,
      commercialWriteUntil: null as string | null,
      scope: {
        storeId: "store-a",
        userId: "user-a",
        role: "OWNER",
      },
      products: [{
        id: "product-a",
        name: "Test Product",
        salePrice: "12.50",
        purchasePrice: "7.00",
        vatRate: "20.00",
        minStock: "1.000",
        active: true,
        categoryId: null,
        categoryName: null,
        unit: "PIECE",
        quantity: "10.000",
        averageCost: "7.00",
        inventoryValue: "70.00",
        barcodes: ["1234567890123"],
        updatedAt: now,
      }],
      categories: [],
      customers: [],
      suppliers: [],
      cashSession: {
        id: "session-a",
        openingAmount: "0.00",
        openedAt: now,
        activityVersion: 0,
      },
    };

    window.fetch = async () =>
      new Response(JSON.stringify(catalog), {
        status: 200,
      });

    await api.syncOfflineCatalog(scope);

    const stock = () =>
      api.getAvailableOfflineStock(scope, "product-a");

    const sell = (quantity: number) => {
      const total = (quantity * 12.50).toFixed(2);

      return api.recordLocalSale(scope, {
        items: [{ productId: "product-a", quantity }],
        paymentMethod: "CASH",
        discountInput: "0",
        cashReceivedInput: total,
        financialSnapshot: {
          products: [{
            productId: "product-a",
            unitPrice: "12.50",
            vatRate: "20.00",
          }],
          subtotal: total,
          discountTotal: "0.00",
          total,
        },
      }, "session-a");
    };

    const initial = await stock();

    await sell(3);

    const afterSale = await stock();

    const concurrent = await Promise.allSettled([
      sell(5),
      sell(5),
    ]);

    const afterConcurrent = await stock();

    const rejected = await sell(3).then(
      () => false,
      () => true,
    );

    const refreshBlocked =
      await api.syncOfflineCatalog(scope).then(
        () => false,
        () => true,
      );

    const operations =
      await api.getQueuedOperations(scope);

    for (const operation of operations) {
      await api.claimOperation(scope, operation.id);

      await api.markOperationSynced(
        scope,
        operation.id,
        "server-" + operation.id,
      );
    }

    const afterSync = await stock();

    catalog.products[0].quantity = "2.000";
    catalog.products[0].inventoryValue = "14.00";

    await api.syncOfflineCatalog(scope);

    const afterRefresh = await stock();

    // A cached paid deadline and subsequent server denial both prevent new
    // local sales without deleting synced rows or altering reserved stock.
    catalog.commercialWriteUntil = new Date(Date.now() - 1_000).toISOString();
    await api.syncOfflineCatalog(scope);
    const expiredDenied = await sell(1).then(() => false, () => true);
    catalog.commercialWriteUntil = new Date(Date.now() + 60_000).toISOString();
    await api.syncOfflineCatalog(scope);
    window.fetch = async () => new Response(JSON.stringify({ error: "SAAS_READ_ONLY" }), { status: 403 });
    await api.syncOfflineCatalog(scope).catch(() => undefined);
    const commercialDenied = await sell(1).then(() => false, () => true);
    const afterDenialStock = await stock();
    const afterDenialCount = (await api.getQueuedOperations(scope)).length;
    catalog.commercialWriteUntil = new Date(Date.now() + 60_000).toISOString();
    window.fetch = async () => new Response(JSON.stringify(catalog), { status: 200 });
    await api.syncOfflineCatalog(scope);
    await sell(1);
    const afterRenewal = await stock();

    return {
      initial,
      afterSale,
      afterConcurrent,
      rejected,
      refreshBlocked,
      successfulConcurrent: concurrent.filter(
        result => result.status === "fulfilled",
      ).length,
      operationCount: operations.length,
      afterSync,
      afterRefresh, expiredDenied, commercialDenied, afterDenialStock, afterDenialCount, afterRenewal,
    };
  });

  expect(result).toEqual({
    initial: "10.000",
    afterSale: "7.000",
    afterConcurrent: "2.000",
    rejected: true,
    refreshBlocked: true,
    successfulConcurrent: 1,
    operationCount: 2,
    afterSync: "2.000",
    afterRefresh: "2.000", expiredDenied: true, commercialDenied: true, afterDenialStock: "2.000", afterDenialCount: 2, afterRenewal: "1.000",
  });
});


test("offline sale enqueue is idempotent and rejects operation ID conflicts", async ({
  page,
  context,
}) => {
  const bundle = await build({
    entryPoints: ["tests/offline/browser-entry.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    globalName: "OfflineTest",
  });

  await context.route("http://localhost:3199/**", route =>
    route.fulfill({
      contentType: "text/html",
      body: "<html><body>Idempotency Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");
  await page.addScriptTag({
    content: bundle.outputFiles[0].text,
  });

  const result = await page.evaluate(async () => {
    const api = (window as unknown as { OfflineTest: typeof import("./browser-entry") }).OfflineTest;

    const scope = api.createOfflineScope("store-a", "user-a");
    const otherScope = api.createOfflineScope("store-b", "user-b");

    const id = "12345678-1234-4234-8234-123456789012";

    const payload = {
      items: [{ productId: "product-a", quantity: 2 }],
      paymentMethod: "CASH" as const,
      discountInput: "0",
      cashReceivedInput: "25.00",
      financialSnapshot: {
        products: [{ productId: "product-a", unitPrice: "12.50", vatRate: "0" }],
        subtotal: "25.00", discountTotal: "0.00", total: "25.00",
      },
    };

    const first = await api.enqueueOfflineSale(
      scope, payload, "session-a", id,
    );

    const duplicate = await api.enqueueOfflineSale(
      scope,
      {
        cashReceivedInput: "25.00",
        discountInput: "0",
        paymentMethod: "CASH",
        items: [{ quantity: 2, productId: "product-a" }],
        financialSnapshot: payload.financialSnapshot,
      },
      "session-a",
      id,
    );

    const changedPayloadRejected = await api.enqueueOfflineSale(
      scope,
      {
        ...payload,
        items: [{ productId: "product-a", quantity: 3 }],
      },
      "session-a",
      id,
    ).then(() => false, () => true);

    const changedScopeRejected = await api.enqueueOfflineSale(
      otherScope, payload, "session-a", id,
    ).then(() => false, () => true);

    const operations = await api.getQueuedOperations(scope);
    const otherOperations = await api.getQueuedOperations(otherScope);

    return {
      sameId: first.id === duplicate.id,
      sameCreatedAt: first.createdAt === duplicate.createdAt,
      changedPayloadRejected,
      changedScopeRejected,
      operationCount: operations.length,
      otherOperationCount: otherOperations.length,
    };
  });

  expect(result).toEqual({
    sameId: true,
    sameCreatedAt: true,
    changedPayloadRejected: true,
    changedScopeRejected: true,
    operationCount: 1,
    otherOperationCount: 0,
  });
});


test("repeated offline sale does not deduct stock twice", async ({
  page,
  context,
}) => {
  const bundle = await build({
    entryPoints: ["tests/offline/browser-entry.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    globalName: "OfflineTest",
  });

  await context.route("http://localhost:3199/**", route =>
    route.fulfill({
      contentType: "text/html",
      body: "<html><body>Repeated Sale Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");
  await page.addScriptTag({
    content: bundle.outputFiles[0].text,
  });

  const result = await page.evaluate(async () => {
    const api = (window as unknown as { OfflineTest: typeof import("./browser-entry") }).OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");
    const now = new Date().toISOString();

    const catalog = {
      schemaVersion: 1,
      generatedAt: now,
      scope: {
        storeId: "store-a",
        userId: "user-a",
        role: "OWNER",
      },
      products: [{
        id: "product-a",
        name: "Test Product",
        salePrice: "12.50",
        purchasePrice: "7.00",
        vatRate: "20.00",
        minStock: "1.000",
        active: true,
        categoryId: null,
        categoryName: null,
        unit: "PIECE",
        quantity: "3.000",
        averageCost: "7.00",
        inventoryValue: "21.00",
        barcodes: [],
        updatedAt: now,
      }],
      categories: [],
      customers: [],
      suppliers: [],
      cashSession: {
        id: "session-a",
        openingAmount: "0.00",
        openedAt: now,
        activityVersion: 0,
      },
    };

    window.fetch = async () =>
      new Response(JSON.stringify(catalog), { status: 200 });

    await api.syncOfflineCatalog(scope);

    const operationId = "12345678-1234-4234-8234-123456789012";

    const payload = {
      items: [{ productId: "product-a", quantity: 2 }],
      paymentMethod: "CASH" as const,
      discountInput: "0",
      cashReceivedInput: "25.00",
      financialSnapshot: {
        products: [{
          productId: "product-a",
          unitPrice: "12.50",
          vatRate: "20.00",
        }],
        subtotal: "25.00",
        discountTotal: "0.00",
        total: "25.00",
      },
    };

    const first = await api.recordLocalSale(
      scope, payload, "session-a", operationId,
    );

    const duplicate = await api.recordLocalSale(
      scope, payload, "session-a", operationId,
    );

    return {
      sameId: first.id === duplicate.id,
      stock: await api.getAvailableOfflineStock(scope, "product-a"),
      operations: (await api.getQueuedOperations(scope)).length,
    };
  });

  expect(result).toEqual({
    sameId: true,
    stock: "1.000",
    operations: 1,
  });
});

test("offline sales reject card and mixed payments", async ({
  page,
  context,
}) => {
  const bundle = await build({
    entryPoints: ["tests/offline/browser-entry.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    globalName: "OfflineTest",
  });

  await context.route("http://localhost:3199/**", route =>
    route.fulfill({
      contentType: "text/html",
      body: "<html><body>Offline Payment Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");
  await page.addScriptTag({
    content: bundle.outputFiles[0].text,
  });

  const result = await page.evaluate(async () => {
    const api = (window as unknown as { OfflineTest: typeof import("./browser-entry") }).OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");

    const basePayload = {
      items: [{ productId: "product-a", quantity: 1 }],
      discountInput: "0",
      cashReceivedInput: "",
      financialSnapshot: {
        products: [{
          productId: "product-a",
          unitPrice: "12.50",
          vatRate: "20.00",
        }],
        subtotal: "12.50",
        discountTotal: "0.00",
        total: "12.50",
      },
    };

    const rejected = async (payload: unknown) =>
      await api.recordLocalSale(
        scope, payload as Parameters<typeof api.recordLocalSale>[1], "session-a",
      ).then(
        () => false,
        (error: Error) =>
          error.message === "OFFLINE_PAYMENT_METHOD_NOT_ALLOWED",
      );

    return {
      cardRejected: await rejected({
        ...basePayload,
        paymentMethod: "CARD",
      }),
      mixedRejected: await rejected({
        ...basePayload,
        paymentMethod: "MIXED",
      }),
      splitsRejected: await rejected({
        ...basePayload,
        paymentMethod: "CASH",
        paymentSplitsInput: [
          { method: "CASH", amount: "5.00" },
          { method: "CARD", amount: "7.50" },
        ],
      }),
    };
  });

  expect(result).toEqual({
    cardRejected: true,
    mixedRejected: true,
    splitsRejected: true,
  });
});
