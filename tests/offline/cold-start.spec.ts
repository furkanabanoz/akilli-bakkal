import { test, expect, chromium, type BrowserContext, type Page } from "@playwright/test";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

declare global { interface Window { RecoveryTest: { logout(): Promise<void> } } }

async function records<T>(page: Page, table: string): Promise<T[]> {
  return page.evaluate(async (table) => {
    const request = indexedDB.open("akilli-bakkal-offline");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      const read = db.transaction(table, "readonly").objectStore(table).getAll();
      return await new Promise<T[]>((resolve, reject) => {
        read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error);
      });
    } finally { db.close(); }
  }, table);
}

test("same POS survives browser restart offline, syncs once and respects logout/user boundaries", async () => {
  test.setTimeout(150_000);
  execFileSync(process.execPath, ["scripts/build-offline-pos.mjs"], { stdio: "pipe", windowsHide: true });
  const onlineBundle = await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from "react"; import {createRoot} from "react-dom/client";
      import PosTerminal from "./src/app/(workspace)/sales/pos-terminal";
      import {clearPreparedPosSession} from "./src/lib/offline/recovery-session";
      window.RecoveryTest={logout:clearPreparedPosSession};
      createRoot(document.getElementById("root")).render(<PosTerminal storeId="recovery-store" userId={document.body.dataset.user}
        products={[{id:"recovery-product",name:"Recovery Product",price:12.5,stock:Number(document.body.dataset.stock),barcode:"8690000000001",category:"Genel",unit:"PIECE",vatRate:20}]} />);
    ` }, bundle: true, write: false, format: "iife", platform: "browser",
    define: { "process.env.NODE_ENV": '"test"' },
    plugins: [{ name: "recovery-test-boundaries", setup(builder) {
      builder.onResolve({ filter: /^(next\/navigation|next\/link)$/ }, (args) => ({ path: args.path, namespace: "boundary" }));
      builder.onResolve({ filter: /^\.\/(actions|pos-tools-actions)$/ }, () => ({ path: "actions", namespace: "boundary" }));
      builder.onLoad({ filter: /.*/, namespace: "boundary" }, (args) => ({ resolveDir: process.cwd(), loader: "js",
        contents: args.path === "next/navigation" ? 'const router={refresh(){}};export const useRouter=()=>router;'
          : args.path === "next/link" ? 'import React from "react";export default function Link(p){return React.createElement("a",p,p.children);}'
            : 'const denied=async()=>{throw Error("Unexpected online action")};export {denied as completeSale,denied as collectPosCustomerPayment,denied as savePosFavorites};',
      }));
    } }],
  });
  const sales = new Map<string, { userId: string; paymentMethod: string }>();
  let responseDropped = false;
  const assets: Record<string, [string, string]> = {
    "/sw.js": ["public/sw.js", "text/javascript"],
    "/pos-offline.html": ["public/pos-offline.html", "text/html"],
    "/offline-pos.js": ["public/offline-pos.js", "text/javascript"],
    "/offline-pos.css": ["public/offline-pos.css", "text/css"],
    "/theme-init.js": ["public/theme-init.js", "text/javascript"],
    "/offline.html": ["public/offline.html", "text/html"],
    "/icons/icon-192.png": ["public/icons/icon-192.png", "image/png"],
    "/icons/icon-512.png": ["public/icons/icon-512.png", "image/png"],
  };
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const user = request.headers.cookie?.includes("recovery-user=b") ? "recovery-b" : "recovery-a";
      response.setHeader("Cache-Control", "no-store");
      const json = (body: unknown, status = 200) => { response.writeHead(status, { "Content-Type": "application/json" }); response.end(JSON.stringify(body)); };
      if (assets[url.pathname]) {
        const [file, type] = assets[url.pathname]; response.writeHead(200, { "Content-Type": type }); response.end(await readFile(file)); return;
      }
      if (url.pathname === "/online.js") { response.writeHead(200, { "Content-Type": "text/javascript" }); response.end(onlineBundle.outputFiles[0].text); return; }
      if (url.pathname === "/switch-user") { response.writeHead(303, { "Set-Cookie": "recovery-user=b; Path=/; SameSite=Lax", Location: "/sales" }); response.end(); return; }
      if (url.pathname === "/api/pos-health") { response.writeHead(204, { "X-Pos-Health": "ready" }); response.end(); return; }
      if (url.pathname === "/api/offline/catalog") {
        const now = new Date().toISOString();
        json({ schemaVersion: 1, generatedAt: now, scope: { storeId: "recovery-store", userId: user, role: "CASHIER" },
          products: [{ id: "recovery-product", name: "Recovery Product", salePrice: "12.50", purchasePrice: null,
            vatRate: "20", minStock: "0", active: true, categoryId: null, categoryName: null, unit: "PIECE",
            quantity: String(10 - sales.size), averageCost: null, inventoryValue: null, barcodes: ["8690000000001"], updatedAt: now }],
          categories: [], customers: [{ id: "recovery-customer", name: "Recovery Customer", balance: "100.00" }], suppliers: [],
          cashSession: { id: "recovery-cash", openingAmount: "0", openedAt: now, activityVersion: sales.size },
        }); return;
      }
      if (url.pathname === "/api/offline/sales") {
        let body = ""; for await (const chunk of request) body += chunk;
        const sale = JSON.parse(body) as { idempotencyKey: string; userId: string; storeId: string; payload: { paymentMethod: string } };
        if (sale.userId !== user || sale.storeId !== "recovery-store") { json({ success: false }, 403); return; }
        sales.set(sale.idempotencyKey, { userId: user, paymentMethod: sale.payload.paymentMethod });
        if (!responseDropped) { responseDropped = true; response.destroy(); return; }
        json({ success: true, saleId: `saved-${sale.idempotencyKey}` }); return;
      }
      if (url.pathname === "/sales" || url.pathname === "/") {
        response.writeHead(200, { "Content-Type": "text/html" });
        response.end(`<html><body data-user="${user}" data-stock="${10 - sales.size}"><div id="root"></div><script src="/online.js"></script></body></html>`); return;
      }
      response.writeHead(404); response.end();
    })().catch(() => { response.writeHead(500); response.end(); });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("TEST_SERVER_ADDRESS");
  const origin = `http://127.0.0.1:${address.port}`;
  const profile = await mkdtemp(join(tmpdir(), "akilli-recovery-browser-"));
  let context: BrowserContext | undefined;
  const launch = () => chromium.launchPersistentContext(profile, { headless: true, serviceWorkers: "allow", viewport: { width: 1280, height: 900 } });
  type Drafts = { userId: string; drafts: { note: string; items: { quantity: number }[] }[] };
  type Operation = { userId: string; status: string; payload: { paymentMethod: string } };
  try {
    context = await launch(); let page = context.pages()[0];
    await page.goto(`${origin}/sales`);
    await expect.poll(async () => (await records<{ id: string }>(page, "offlineSessionState")).some((record) => record.id === "current")).toBe(true);
    await expect.poll(() => page.evaluate(async () => !!navigator.serviceWorker.controller && !!await caches.match("/pos-offline.html"))).toBe(true);
    const scan = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
    await scan.fill("8690000000001"); await scan.press("Enter");
    await page.getByText(/^Sepet adı ve notu/).click();
    await page.getByLabel("Satış notu").fill("A private held basket");
    await page.getByRole("button", { name: "Satışı beklet", exact: true }).click();
    await scan.fill("8690000000001"); await scan.press("Enter");
    await context.setOffline(true);
    await page.getByLabel("Alınan nakit").fill("20");
    await page.getByRole("button", { name: "Satışı tamamla", exact: true }).click();
    await expect.poll(async () => (await records<Operation>(page, "operations")).length).toBe(1);
    await expect(page.getByLabel("Satış notu")).toHaveValue("A private held basket");
    expect(await page.evaluate(async () => {
      const cached = await Promise.all((await caches.keys()).map((name) => caches.open(name)));
      const requests = (await Promise.all(cached.map((cache) => cache.keys()))).flat();
      return requests.some((request) => new URL(request.url).pathname.startsWith("/api/"));
    })).toBe(false);
    await context.close(); context = await launch(); await context.setOffline(true); page = context.pages()[0];
    await page.goto(`${origin}/sales`);
    await expect(page.getByRole("heading", { name: "Satış sepeti" })).toBeVisible();
    await expect(page).toHaveURL(`${origin}/sales`);
    await expect(page.getByLabel("Satış notu")).toHaveValue("A private held basket");
    await expect(page.getByRole("button", { name: "Kart", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Çoklu ödeme", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Veresiye", exact: true }).click();
    await page.getByPlaceholder("Müşteri adının en az 2 harfini yazın").fill("Recovery");
    await page.getByRole("button", { name: "Recovery Customer", exact: true }).click();
    await page.getByRole("button", { name: "Satışı tamamla", exact: true }).click();
    await expect.poll(async () => (await records<Operation>(page, "operations")).length).toBe(2);
    await context.setOffline(false);
    // The offline shell deliberately navigates back to the online POS once it
    // can hand off. Wait for that document before reading IndexedDB; evaluating
    // against the old document during navigation can destroy the context.
    await page.waitForFunction(() => typeof window.RecoveryTest?.logout === "function", undefined, { timeout: 90_000 });
    await expect.poll(async () => (await records<Operation>(page, "operations")).filter((op) => op.status === "SYNCED").length,
      { timeout: 90_000 }).toBe(2);
    expect(sales.size).toBe(2); expect([...sales.values()].every((sale) => sale.userId === "recovery-a")).toBe(true);
    expect(responseDropped).toBe(true);
    await page.getByPlaceholder("Ürün adı yaz veya barkod okut...").fill("8690000000001");
    await page.getByPlaceholder("Ürün adı yaz veya barkod okut...").press("Enter");
    await page.getByText(/^Sepet adı ve notu/).click();
    await page.getByLabel("Satış notu").fill("A only private draft");
    await expect.poll(async () => (await records<Drafts>(page, "saleDrafts"))[0].drafts.some((draft) => draft.note === "A only private draft")).toBe(true);
    await page.evaluate(() => window.RecoveryTest.logout());
    await page.goto(`${origin}/switch-user`);
    await expect(page.getByLabel("Satış notu")).toHaveValue("");
    await expect.poll(async () => (await records<{ id: string; scope?: { userId: string } }>(page, "offlineSessionState"))
      .find((record) => record.id === "current")?.scope?.userId).toBe("recovery-b");
    await context.close(); context = await launch(); await context.setOffline(true); page = context.pages()[0];
    await page.goto(`${origin}/sales`);
    await expect(page.getByLabel("Satış notu")).toHaveValue("");
    await expect(page.getByLabel("Recovery Product miktarı")).toHaveCount(0);
    expect((await records<Drafts>(page, "saleDrafts")).find((workspace) => workspace.userId === "recovery-a")?.drafts.some((draft) => draft.note === "A only private draft")).toBe(true);
    expect((await records<Operation>(page, "operations")).length).toBe(2);
  } finally {
    await context?.close(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve()));
    const target = resolve(profile), allowed = resolve(tmpdir()) + sep;
    if (!target.startsWith(allowed) || !target.includes("akilli-recovery-browser-")) throw Error("UNSAFE_TEST_PROFILE_PATH");
    await rm(target, { recursive: true, force: true });
  }
});
