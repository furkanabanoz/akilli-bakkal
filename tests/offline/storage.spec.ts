import { test, expect } from "@playwright/test";
import { build } from "esbuild";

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
    const api = (window as any).OfflineTest;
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
      uniqueIds: new Set(operations.map((op: any) => op.id)).size,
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
    const api = (window as any).OfflineTest;
    const scope = api.createOfflineScope("store-a", "user-a");

    return {
      count: await api.countUnsyncedOperations(scope),
      deviceId: scope.deviceId,
    };
  });

  expect(restored.count).toBe(20);
  expect(restored.deviceId).toBe(result.deviceId);
});
