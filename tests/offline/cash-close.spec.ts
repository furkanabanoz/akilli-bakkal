import { expect, test } from "@playwright/test";
import { build } from "esbuild";

test("cash close blocks a pending local sale but excludes other stores", async ({ page }) => {
  const bundle = await build({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import CashCloseForm from "./src/app/(workspace)/cash/close-form";
        import { getOfflineDb } from "./src/lib/offline/db";
        window.seedCashOperations = async () => {
          await getOfflineDb().operations.bulkPut([
            {id:"local",type:"SALE",cashSessionId:"till-a",storeId:"store-a",status:"PENDING"},
            {id:"other",type:"SALE",cashSessionId:"till-a",storeId:"store-b",status:"PENDING"}
          ]);
        };
        window.resolveCashOperation = () => getOfflineDb().operations.update("local",{status:"SYNCED"});
        createRoot(document.getElementById("root")).render(
          <CashCloseForm sessionId="till-a" storeId="store-a" canApproveDifference={true}/>
        );
      `,
      resolveDir: process.cwd(), loader: "tsx",
    },
    bundle: true, write: false, platform: "browser", format: "iife",
    plugins: [{
      name: "stub-cash-close-action",
      setup(builder) {
        builder.onResolve({ filter: /^\.\/actions$/ }, args =>
          args.importer.replaceAll("\\", "/").endsWith("/cash/close-form.tsx")
            ? { path: "close", namespace: "cash-close-test" } : undefined);
        builder.onLoad({ filter: /.*/, namespace: "cash-close-test" }, () => ({
          contents: 'export async function closeCashSession(){window.cashCloseInvoked = true;}',
        }));
      },
    }],
  });
  await page.route("http://localhost:3199/**", route => route.fulfill({
    contentType: "text/html", body: '<div id="root"></div>',
  }));
  await page.goto("http://localhost:3199/cash");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => (window as unknown as { seedCashOperations(): Promise<void> }).seedCashOperations());
  await page.getByLabel("Sayılan nakit").fill("100");
  await page.getByLabel("Fark açıklaması").fill("Sayım kontrolü");
  await page.getByRole("button", { name: "Kasayı kapat" }).click();
  await expect(page.getByRole("alert")).toContainText("aktarılmamış veya sonucu belirsiz satış");
  await expect(page.getByLabel("Sayılan nakit")).toHaveValue("100");
  await expect(page.getByLabel("Fark açıklaması")).toHaveValue("Sayım kontrolü");
  await page.evaluate(() => (window as unknown as { resolveCashOperation(): Promise<void> }).resolveCashOperation());
  await page.getByRole("button", { name: "Kasayı kapat" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { cashCloseInvoked?: boolean }).cashCloseInvoked)).toBe(true);
});
