import { test, expect } from "@playwright/test";
import { build } from "esbuild";

test("offline sale synchronization and recovery", async ({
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
      body: "<html><body>Offline Sync Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");
  await page.addScriptTag({
    content: bundle.outputFiles[0].text,
  });

  const result = await page.evaluate(async () => {
    const api = (window as Window & {
      OfflineTest?: typeof import("./browser-entry");
    }).OfflineTest;
    if (!api) throw new Error("Offline test browser API was not loaded");
    const scope = api.createOfflineScope("store-a", "user-a");
    const db = api.getOfflineDb();

    const payload = {
      items: [{ productId: "product-a", quantity: 1 }],
      paymentMethod: "CASH" as const,
      discountInput: "0",
      cashReceivedInput: "20.00",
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

    const requests: string[] = [];

    const first = await api.enqueueOfflineSale(
      scope, payload, "cash-session-a",
    );

    window.fetch = async (_url, options) => {
      const body = JSON.parse(String(options?.body));
      requests.push(body.idempotencyKey);

      return Response.json({
        success: true,
        saleId: "server-sale-a",
      });
    };

    const synced = await api.syncPendingSales(scope);
    const firstResult = await db.operations.get(first.id);

    const second = await api.enqueueOfflineSale(
      scope, payload, "cash-session-a",
    );

    window.fetch = async (_url, options) => {
      const body = JSON.parse(String(options?.body));
      requests.push(body.idempotencyKey);
      throw new Error("NETWORK_INTERRUPTED");
    };

    await api.syncPendingSales(scope);
    const failed = await db.operations.get(second.id);

    await db.operations.update(second.id, {
      nextRetryAt: new Date(0).toISOString(),
    });

    window.fetch = async (_url, options) => {
      const body = JSON.parse(String(options?.body));
      requests.push(body.idempotencyKey);

      return Response.json({
        success: true,
        saleId: "server-sale-b",
      });
    };

    await api.syncPendingSales(scope);
    const recovered = await db.operations.get(second.id);

    const third = await api.enqueueOfflineSale(
      scope, payload, "cash-session-a",
    );

    window.fetch = async () =>
      Response.json({
        success: true,
      });

    await api.syncPendingSales(scope);
    const invalidResponse = await db.operations.get(third.id);

    await db.operations.update(third.id, {
      nextRetryAt: new Date(0).toISOString(),
    });

    window.fetch = async () =>
      Response.json({
        success: false,
        code: "OFFLINE_FINANCIAL_CONFLICT",
      }, { status: 409 });

    await api.syncPendingSales(scope);
    const conflict = await db.operations.get(third.id);

    Object.defineProperty(navigator, "locks", { value: undefined });
    const fourth = await api.enqueueOfflineSale(scope, payload, "cash-session-a");
    let fallbackRequests = 0;
    window.fetch = async () => {
      fallbackRequests++;
      return Response.json({ success: true, saleId: "server-sale-d" });
    };
    const fallbackResults = await Promise.all([
      api.syncPendingSales(scope),
      api.syncPendingSales(scope),
    ]);

    return {
      synced,
      firstResult,
      failed,
      recovered,
      invalidResponse,
      conflict,
      fallbackRequests,
      fallbackResults,
      fallbackOperation: await db.operations.get(fourth.id),
      requests,
      firstId: first.id,
      secondId: second.id,
      unsynced: await api.countUnsyncedOperations(scope),
    };
  });

  expect(result.synced).toBe(1);
  expect(result.firstResult?.status).toBe("SYNCED");
  expect(result.firstResult?.serverId).toBe("server-sale-a");

  expect(result.failed?.status).toBe("FAILED");
  expect(result.failed?.nextRetryAt).toBeTruthy();

  expect(result.recovered?.status).toBe("SYNCED");
  expect(result.recovered?.attempts).toBe(2);

  expect(result.requests).toEqual([
    result.firstId,
    result.secondId,
    result.secondId,
  ]);

  expect(result.invalidResponse?.status).toBe("FAILED");
  expect(result.conflict?.status).toBe("CONFLICT");
  expect(result.fallbackRequests).toBe(1);
  expect(result.fallbackResults.sort()).toEqual([0, 1]);
  expect(result.fallbackOperation?.status).toBe("SYNCED");
  expect(result.unsynced).toBe(1);
});

test("two tabs without Web Locks send an offline sale only once", async ({ context }) => {
  const bundle = await build({
    entryPoints: ["tests/offline/browser-entry.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    globalName: "OfflineTest",
  });
  const origin = "http://localhost:3199";
  await context.route(origin + "/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<html></html>" })
  );
  const received = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let requests = 0;
  await context.route(origin + "/api/offline/sales", async (route) => {
    requests++;
    received.resolve();
    await release.promise;
    await route.fulfill({ json: { success: true, saleId: "server-sale" } });
  });

  const tabs = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all(tabs.map(async (tab) => {
    await tab.goto(origin);
    await tab.addScriptTag({ content: bundle.outputFiles[0].text });
    await tab.evaluate(() => {
      Object.defineProperty(navigator, "locks", { value: undefined });
    });
  }));
  await tabs[0].evaluate(async () => {
    const api = window.OfflineTest;
    const scope = api.createOfflineScope("store", "cashier");
    await api.enqueueOfflineSale(scope, {
      items: [{ productId: "product", quantity: 1 }],
      paymentMethod: "CASH",
      discountInput: "0",
      cashReceivedInput: "10.00",
      financialSnapshot: {
        products: [{ productId: "product", unitPrice: "10.00", vatRate: "0" }],
        subtotal: "10.00",
        discountTotal: "0.00",
        total: "10.00",
      },
    }, "cash-session");
  });
  const sync = (tab: (typeof tabs)[number]) => tab.evaluate(() => {
    const api = window.OfflineTest;
    return api.syncPendingSales(api.createOfflineScope("store", "cashier"));
  });

  const first = sync(tabs[0]);
  try {
    await received.promise;
    expect(await sync(tabs[1])).toBe(0);
    expect(requests).toBe(1);
  } finally {
    release.resolve();
  }
  expect(await first).toBe(1);
});
