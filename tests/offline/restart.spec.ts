import { test, expect, chromium } from "@playwright/test";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

declare global {
  interface Window {
    OfflineTest: typeof import("./browser-entry");
  }
}

test("offline records survive browser restart", async () => {
  const bundle = await build({
    entryPoints: ["tests/offline/browser-entry.ts"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    globalName: "OfflineTest",
  });

  const profile = await mkdtemp(
    join(tmpdir(), "akilli-bakkal-offline-test-"),
  );

  const script = bundle.outputFiles[0].text;

  async function openBrowser() {
    const context = await chromium.launchPersistentContext(
      profile,
      { headless: true },
    );

    try {
      await context.route("http://localhost:3199/**", route =>
        route.fulfill({
          contentType: "text/html",
          body: "<html><body>Restart Test</body></html>",
        }),
      );

      const page = context.pages()[0] ?? await context.newPage();

      await page.goto("http://localhost:3199");
      await page.addScriptTag({ content: script });
      await context.setOffline(true);

      return { context, page };
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  try {
    const first = await openBrowser();
    let saved;

    try {
      saved = await first.page.evaluate(async () => {
        const api = window.OfflineTest;
        const scope = api.createOfflineScope("store-a", "user-a");

        const operation = await api.enqueueOperation(
          scope,
          "SALE",
          { total: "125.00" },
        );
        const onlineKey = crypto.randomUUID();
        await api.claimOnlineCheckout(
          ["store-a", "user-a"],
          [onlineKey, [{ productId: "product-a", quantity: 1 }], "CASH", undefined, "0", "125.00"],
          "browser-before-restart",
        );

        return {
          id: operation.id,
          deviceId: scope.deviceId,
          onlineKey,
        };
      });
    } finally {
      await first.context.close();
    }

    const second = await openBrowser();

    try {
      const restored = await second.page.evaluate(async () => {
        const api = window.OfflineTest;
        const scope = api.createOfflineScope("store-a", "user-a");
        const operations = await api.getQueuedOperations(scope);

        return {
          deviceId: scope.deviceId,
          operations,
          checkout: await api.readOnlineCheckout(["store-a", "user-a"]),
          otherUserCheckout: await api.readOnlineCheckout(["store-a", "user-b"]),
        };
      });

      expect(restored.deviceId).toBe(saved.deviceId);
      expect(restored.operations).toHaveLength(1);
      expect(restored.operations[0].id).toBe(saved.id);
      expect(restored.operations[0].status).toBe("PENDING");
      expect(restored.operations[0].payload).toEqual({ total: "125.00" });
      expect(restored.checkout?.args[0]).toBe(saved.onlineKey);
      expect(restored.checkout?.owner).toBe("browser-before-restart");
      expect(restored.otherUserCheckout).toBeUndefined();
    } finally {
      await second.context.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
