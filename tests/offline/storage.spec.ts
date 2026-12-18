import { test, expect } from "@playwright/test";
import { build } from "esbuild";

test("review retry preserves the original scoped sale and never reopens a synced operation", async ({ page, context }) => {
  const bundle = await build({ entryPoints: ["tests/offline/browser-entry.ts"], bundle: true, write: false,
    platform: "browser", format: "iife", globalName: "OfflineTest" });
  await context.route("http://localhost:3199/**", (route) => route.fulfill({ contentType: "text/html", body: "<html></html>" }));
  await page.goto("http://localhost:3199/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const result = await page.evaluate(async () => {
    const api = window.OfflineTest;
    const scope = api.createOfflineScope("retry-store", "retry-user");
    const payload = { items: [{ productId: "retry-product", quantity: 1 }], marker: "immutable" };
    const queued = await api.enqueueOperation(scope, "SALE", payload, { cashSessionId: "original-cash" });
    const claimed = await api.claimOperation(scope, queued.id);
    if (!claimed) throw Error("CLAIM_FAILED");
    await api.markOperationConflict(scope, queued.id, "OFFLINE_FINANCIAL_CONFLICT", "review", claimed.attempts);
    const wrongScope = await api.retryOfflineSale({ ...scope, userId: "other-user" }, queued.id, claimed.attempts);
    const stale = await api.retryOfflineSale(scope, queued.id, claimed.attempts + 1);
    const retried = await api.retryOfflineSale(scope, queued.id, claimed.attempts);
    const preserved = (await api.getQueuedOperations(scope))[0];
    const next = await api.claimOperation(scope, queued.id);
    if (!next) throw Error("RECLAIM_FAILED");
    await api.markOperationSynced(scope, queued.id, "server-sale", next.attempts);
    return { wrongScope, stale, retried, id: preserved.id === queued.id,
      cash: preserved.cashSessionId, payload: preserved.payload,
      reopenSynced: await api.retryOfflineSale(scope, queued.id, next.attempts) };
  });
  expect(result).toEqual({ wrongScope: false, stale: false, retried: true, id: true,
    cash: "original-cash", payload: { items: [{ productId: "retry-product", quantity: 1 }], marker: "immutable" }, reopenSynced: false });
});

test("offline queue persistence and scope isolation", async ({ page, context }) => {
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
      body: "<html><body>Offline Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");

  const script = bundle.outputFiles[0].text;

  await page.addScriptTag({ content: script });
  await context.setOffline(true);

  const result = await page.evaluate(async () => {
    const api = window.OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");

    for (let i = 0; i < 20; i++) {
      await api.enqueueOperation(scope, "SALE", {
        testNumber: i,
        total: "25.00",
      });
    }

    const operations = await api.getQueuedOperations(scope);

    return {
      count: operations.length,
      uniqueIds: new Set(operations.map((op) => op.id)).size,
      pending: await api.countUnsyncedOperations(scope),
      deviceId: scope.deviceId,
      otherUser: await api.countUnsyncedOperations(
        api.createOfflineScope("store-a", "user-b"),
      ),
      otherStore: await api.countUnsyncedOperations(
        api.createOfflineScope("store-b", "user-a"),
      ),
    };
  });

  expect(result.count).toBe(20);
  expect(result.uniqueIds).toBe(20);
  expect(result.pending).toBe(20);
  expect(result.otherUser).toBe(0);
  expect(result.otherStore).toBe(0);

  await context.setOffline(false);
  await page.reload();
  await page.addScriptTag({ content: script });

  const restored = await page.evaluate(async () => {
    const api = window.OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");

    return {
      count: await api.countUnsyncedOperations(scope),
      deviceId: scope.deviceId,
    };
  });

  expect(restored.count).toBe(20);
  expect(restored.deviceId).toBe(result.deviceId);
});

test("offline queue lifecycle, retry, conflict and interrupted recovery", async ({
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
      body: "<html><body>Queue Lifecycle Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const result = await page.evaluate(async () => {
    const api = window.OfflineTest;
    const scope = api.createOfflineScope("store-lifecycle", "user-a");

    const operation = await api.enqueueOperation(
      scope,
      "SALE",
      { total: "25.00" },
    );

    const claimed = await api.claimOperation(scope, operation.id);
    const duplicateClaim = await api.claimOperation(scope, operation.id);

    const failed = await api.markOperationFailed(
      scope,
      operation.id,
      "NETWORK_ERROR",
      "Network unavailable",
    );

    const retry = await api.claimOperation(scope, operation.id);

    const conflict = await api.markOperationConflict(
      scope,
      operation.id,
      "CASH_SESSION_MISMATCH",
      "Cash session changed",
    );

    const syncedOperation = await api.enqueueOperation(
      scope,
      "SALE",
      { total: "30.00" },
    );

    await api.claimOperation(scope, syncedOperation.id);

    const synced = await api.markOperationSynced(
      scope,
      syncedOperation.id,
      "server-sale-1",
    );

    const staleOperation = await api.enqueueOperation(
      scope,
      "SALE",
      { total: "40.00" },
    );

    await api.claimOperation(scope, staleOperation.id);

    const db = api.getOfflineDb();

    await db.operations.update(staleOperation.id, {
      updatedAt: new Date(Date.now() - 180000).toISOString(),
    });

    const recovered = await api.recoverStaleSyncingOperations(
      scope,
      120000,
    );

    const finalOperations = await api.getQueuedOperations(scope);

    return {
      claimed: claimed?.status,
      duplicateClaim,
      failed,
      retry: retry?.status,
      conflict,
      synced,
      recovered,
      statuses: finalOperations.map((item) => ({
        id: item.id,
        status: item.status,
        serverId: item.serverId,
      })),
    };
  });

  expect(result.claimed).toBe("SYNCING");
  expect(result.duplicateClaim).toBeNull();
  expect(result.failed).toBe(true);
  expect(result.retry).toBe("SYNCING");
  expect(result.conflict).toBe(true);
  expect(result.synced).toBe(true);
  expect(result.recovered).toBe(1);

  expect(result.statuses.find(
    (item) => item.status === "CONFLICT",
  )).toBeDefined();

  expect(result.statuses.find(
    (item) => item.status === "SYNCED" &&
      item.serverId === "server-sale-1",
  )).toBeDefined();

  expect(result.statuses.find(
    (item) => item.status === "PENDING",
  )).toBeDefined();
});

test("offline cash session is isolated by store, user and device", async ({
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
      body: "<html><body>Cash Session Test</body></html>",
    }),
  );

  await page.goto("http://localhost:3199");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const result = await page.evaluate(async () => {
    const api = window.OfflineTest;
    const scope = api.createOfflineScope("store-cash", "user-a");

    await api.getOfflineDb().cashSessions.put({
      ...scope,
      id: "cash-session-1",
      openingAmount: "500.00",
      openedAt: new Date().toISOString(),
      activityVersion: 1,
      lastVerifiedAt: new Date().toISOString(),
    });

    const session = await api.getOfflineCashSession(scope);
    const otherUser = await api.getOfflineCashSession(
      api.createOfflineScope("store-cash", "user-b"),
    );

    return {
      sessionId: session?.id ?? null,
      openingAmount: session?.openingAmount ?? null,
      otherUser,
    };
  });

  expect(result.sessionId).toBe("cash-session-1");
  expect(result.openingAmount).toBe("500.00");
  expect(result.otherUser).toBeNull();
});
