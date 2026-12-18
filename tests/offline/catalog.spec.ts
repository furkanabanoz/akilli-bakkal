import { test, expect } from "@playwright/test";
import { build } from "esbuild";

test("offline catalog sync, validation and scope isolation", async ({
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

  await context.route("http://localhost:3199/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<html><body>Offline Catalog Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");
  await page.addScriptTag({
    content: bundle.outputFiles[0].text,
  });

  const initial = await page.evaluate(async () => {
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
      products: [
        {
          id: "product-a",
          name: "Test Product",
          salePrice: "12.50",
          purchasePrice: "7.00",
          vatRate: "20.00",
          minStock: "1.000",
          active: true,
          categoryId: "category-a",
          categoryName: "Test Category",
          unit: "PIECE",
          quantity: "10.000",
          averageCost: "7.00",
          inventoryValue: "70.00",
          barcodes: ["1234567890123"],
          updatedAt: now,
        },
      ],
      categories: [
        {
          id: "category-a",
          name: "Test Category",
          updatedAt: now,
        },
      ],
      customers: [
        {
          id: "customer-a",
          name: "Test Customer",
        },
      ],
      suppliers: [
        {
          id: "supplier-a",
          name: "Test Supplier",
          phone: "5551234567",
          email: "supplier@test.local",
          active: true,
          balance: "150.00",
          updatedAt: now,
        },
      ],
      cashSession: null,
    };

    window.fetch = async () =>
      new Response(JSON.stringify(catalog), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });

    const result = await api.syncOfflineCatalog(scope);

    const products = await api.getOfflineProducts(scope);
    const categories = await api.getOfflineCategories(scope);
    const customers = await api.getOfflineCustomers(scope);
    const suppliers = await api.getOfflineSuppliers(scope);
    const barcodeProduct = await api.getOfflineProductByBarcode(
      scope,
      "1234567890123",
    );

    return {
      result,
      products,
      categories,
      customers,
      suppliers,
      barcodeProduct,
      scope,
    };
  });

  expect(initial.result.productCount).toBe(1);
  expect(initial.result.categoryCount).toBe(1);
  expect(initial.products).toHaveLength(1);
  expect(initial.categories).toHaveLength(1);
  expect(initial.result.customerCount).toBe(1);
  expect(initial.result.supplierCount).toBe(1);
  expect(initial.customers).toHaveLength(1);
  expect(initial.customers[0].name).toBe("Test Customer");
  expect(initial.suppliers).toHaveLength(1);
  expect(initial.suppliers[0].balance).toBe("150.00");
  expect(initial.barcodeProduct?.id).toBe("product-a");

  const failureResults = await page.evaluate(async () => {
    const api = (window as unknown as { OfflineTest: typeof import("./browser-entry") }).OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");

    const before = await api.getOfflineProducts(scope);

    window.fetch = async () => {
      throw new Error("NETWORK_ERROR");
    };

    let networkError = false;

    try {
      await api.syncOfflineCatalog(scope);
    } catch {
      networkError = true;
    }

    const afterNetworkFailure =
      await api.getOfflineProducts(scope);

    window.fetch = async () =>
      new Response("{invalid-json", {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });

    let invalidResponseError = false;

    try {
      await api.syncOfflineCatalog(scope);
    } catch {
      invalidResponseError = true;
    }

    const afterInvalidResponse =
      await api.getOfflineProducts(scope);

    return {
      networkError,
      invalidResponseError,
      before,
      afterNetworkFailure,
      afterInvalidResponse,
    };
  });

  expect(failureResults.networkError).toBe(true);
  expect(failureResults.invalidResponseError).toBe(true);
  expect(failureResults.afterNetworkFailure).toEqual(
    failureResults.before,
  );
  expect(failureResults.afterInvalidResponse).toEqual(
    failureResults.before,
  );

  const rollback = await page.evaluate(async () => {
    const api = (window as unknown as { OfflineTest: typeof import("./browser-entry") }).OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");
    const db = api.getOfflineDb();

    const before = await api.getOfflineProducts(scope);

    const now = new Date().toISOString();

    const replacementCatalog = {
      schemaVersion: 1,
      generatedAt: now,
      scope: {
        storeId: "store-a",
        userId: "user-a",
        role: "OWNER",
      },
      products: [
        {
          id: "replacement-product",
          name: "Replacement Product",
          salePrice: "99.00",
          purchasePrice: "50.00",
          vatRate: "20.00",
          minStock: "1.000",
          active: true,
          categoryId: null,
          categoryName: null,
          unit: "PIECE",
          quantity: "5.000",
          averageCost: "50.00",
          inventoryValue: "250.00",
          barcodes: ["9876543210123"],
          updatedAt: now,
        },
      ],
      categories: [],
      customers: [],
      suppliers: [],
      cashSession: null,
    };

    window.fetch = async () =>
      new Response(JSON.stringify(replacementCatalog), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      });

    const originalBulkPut = db.categories.bulkPut;

    db.categories.bulkPut = () => {
      throw new Error("SIMULATED_TRANSACTION_FAILURE");
    };

    let transactionFailed = false;

    try {
      await api.syncOfflineCatalog(scope);
    } catch {
      transactionFailed = true;
    } finally {
      db.categories.bulkPut = originalBulkPut;
    }

    const after = await api.getOfflineProducts(scope);

    return {
      transactionFailed,
      before,
      after,
    };
  });

  expect(rollback.transactionFailed).toBe(true);
  expect(rollback.after).toEqual(rollback.before);
  expect(
    rollback.after.some(
      (product: { id: string }) =>
        product.id === "product-a",
    ),
  ).toBe(true);

  const isolation = await page.evaluate(async () => {
    const api = (window as unknown as { OfflineTest: typeof import("./browser-entry") }).OfflineTest;

    const otherUser = api.createOfflineScope(
      "store-a",
      "user-b",
    );

    const otherStore = api.createOfflineScope(
      "store-b",
      "user-a",
    );

    return {
      otherUser: await api.getOfflineProducts(otherUser),
      otherStore: await api.getOfflineProducts(otherStore),
    };
  });

  expect(isolation.otherUser).toHaveLength(0);
  expect(isolation.otherStore).toHaveLength(0);
});
