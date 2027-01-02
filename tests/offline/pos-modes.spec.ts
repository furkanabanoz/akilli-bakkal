import { test, expect } from "@playwright/test";
import { build } from "esbuild";

declare global {
  interface Window {
    SinglePosTest: {
      mount(userId?: string): void;
      operations(): Promise<{ payload: { paymentMethod: string }; status: string }[]>;
      ready(): Promise<number>;
      drafts(): Promise<{ activeId: string; drafts: { id: string; name: string; note: string; status: string; items: { quantity: number }[] }[] }[]>;
    };
  }
}

test("multi-cart POS persists held carts, reserves stock and completes offline cash/credit once", async ({ page, context }) => {
  const bundle = await build({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import PosTerminal from "./src/app/(workspace)/sales/pos-terminal";
        import { getOfflineDb } from "./src/lib/offline/db";
        window.SinglePosTest = {
          mount: (userId = "user-a") => createRoot(document.getElementById("root")).render(
            <PosTerminal storeId="store-a" userId={userId} favoriteIds={["product-a", "weighted"]} favoritesAvailable={true} canManageFavorites={true} canCollect={true} products={[{
              id:"product-a", name:"Örnek ürün", price:12.5, stock:10,
              barcode:"1234567890123", allBarcodes:["1234567890123","SECONDARY123"],
              packageBarcodes:[{barcode:"PACK006",packageId:"pack-a",name:"6'lı",baseQuantity:"6",baseUnitSnapshot:"PIECE"},{barcode:"PACK002",packageId:"pack-b",name:"2'li",baseQuantity:"2",baseUnitSnapshot:"PIECE"}], category:"Genel", unit:"PIECE", vatRate:20
            }, {id:"weighted", name:"Terazi ürünü", price:40, stock:10, barcode:"", category:"Genel", unit:"KG", vatRate:20}]} />),
          operations: () => getOfflineDb().operations.orderBy("createdAt").toArray(),
          ready: () => getOfflineDb().cashSessions.count(),
          drafts: () => getOfflineDb().saleDrafts.toArray()
        };
      `,
      resolveDir: process.cwd(), loader: "tsx",
    },
    bundle: true, write: false, platform: "browser", format: "iife",
    define: { "process.env.NODE_ENV": '"test"' },
    plugins: [{ name: "isolate-server-boundaries", setup(builder) {
      builder.onResolve({ filter: /^(next\/navigation|next\/link)$/ }, (args) =>
        ({ path: args.path, namespace: "pos-test" }));
      builder.onResolve({ filter: /^\.\/pos-tools-actions$/ }, () => ({ path: "tools-actions", namespace: "pos-test" }));
      builder.onResolve({ filter: /^\.\/actions$/ }, (args) =>
        args.importer.replaceAll("\\", "/").endsWith("/sales/pos-terminal.tsx")
          ? { path: "sales-actions", namespace: "pos-test" } : undefined);
      builder.onLoad({ filter: /.*/, namespace: "pos-test" }, (args) => ({
        resolveDir: process.cwd(), loader: "js",
        contents: args.path === "next/navigation"
          ? 'const router={refresh(){}}; export const useRouter=()=>router;'
          : args.path === "next/link"
            ? 'import React from "react"; export default function Link(p){return React.createElement("a",p,p.children);}'
            : args.path === "tools-actions"
              ? 'export async function savePosFavorites(){return {success:true}}; export async function collectPosCustomerPayment(){return {success:true,balance:"1245.00"}};'
              : 'export async function completeSale(){throw Error("Unexpected online sale");}',
      }));
    } }],
  });
  const now = new Date().toISOString();
  await context.route("http://localhost:3198/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/pos-health") {
      await route.fulfill({ status: 204, headers: { "X-Pos-Health": "ready" } });
    } else if (url.pathname === "/api/sales/campaign-offer") {
      await route.fulfill({ json: { token: "simulated-signed-offer", expiresAt: Date.now() + 60_000,
        subtotal: "25.00", discountTotal: "5.00", total: "20.00",
        lines: [{ productId: "product-a", lineTotal: "20.00" }],
        applied: [{ productId: "product-a", discount: "5.00" }] } });
    } else if (url.pathname === "/api/customers/search") {
      await route.fulfill({ json: { customers: [{id:"customer-a", name:"Örnek Müşteri", balance:"1250.00"}] } });
    } else if (url.pathname === "/api/offline/catalog") {
      await route.fulfill({ json: {
        schemaVersion: 1, generatedAt: now,
        scope: { storeId: "store-a", userId: "user-a", role: "OWNER" },
        products: [{ id: "product-a", name: "Örnek ürün", salePrice: "12.50",
          purchasePrice: "7.00", vatRate: "20.00", minStock: "0.000", active: true,
          categoryId: null, categoryName: null, unit: "PIECE", quantity: "10.000",
          averageCost: "7.00", inventoryValue: "70.00", barcodes: ["1234567890123","SECONDARY123"],
          packageBarcodes:[{barcode:"PACK006",packageId:"pack-a",name:"6'lı",baseQuantity:"6",baseUnitSnapshot:"PIECE"},{barcode:"PACK002",packageId:"pack-b",name:"2'li",baseQuantity:"2",baseUnitSnapshot:"PIECE"}], updatedAt: now },
          {id:"weighted",name:"Terazi ürünü",salePrice:"40.00",purchasePrice:"20.00",vatRate:"20.00",minStock:"0",active:true,categoryId:null,categoryName:null,unit:"KG",quantity:"10",averageCost:"20",inventoryValue:"200",barcodes:[],updatedAt:now}],
        favoriteProductIds: ["product-a", "weighted"],
        customers: [{ id: "customer-a", name: "Örnek Müşteri", balance:"1250.00" }], categories: [], suppliers: [],
        cashSession: { id: "session-a", openingAmount: "0.00", openedAt: now, activityVersion: 0 },
      } });
    } else {
      await route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' });
    }
  });
  await page.goto("http://localhost:3198/sales");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => window.SinglePosTest.mount());
  await expect.poll(() => page.evaluate(() => window.SinglePosTest.ready())).toBe(1);
  const card = page.getByRole("button", { name: "Kart", exact: true });
  const mixed = page.getByRole("button", { name: "Çoklu ödeme", exact: true });
  await expect(card).toBeEnabled();
  await expect(mixed).toBeEnabled();
  const packageScan = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
  const catalogToggle = page.getByRole("button", { name: "Ürünlerim", exact: true });
  const catalog = page.locator("#pos-product-panel");
  await expect(catalogToggle).toHaveAttribute("aria-expanded", "false");
  await expect(catalog).toBeHidden();
  await expect(packageScan).toBeFocused();
  await packageScan.fill("SECONDARY123"); await packageScan.press("Enter");
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveValue("1");
  await page.getByRole("button", {name:"Son eklemeyi geri al",exact:true}).click();
  await packageScan.fill("PACK006"); await packageScan.press("Enter");
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveValue("6");
  await page.getByRole("button", {name:"Son eklemeyi geri al",exact:true}).click();
  await context.setOffline(true); await expect(card).toBeDisabled();
  await packageScan.fill("PACK006"); await packageScan.press("Enter");
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveValue("6");
  await page.getByRole("button", {name:"Son eklemeyi geri al",exact:true}).click();
  await context.setOffline(false); await expect(card).toBeEnabled();
  await expect(catalog).toBeHidden();
  await catalogToggle.click();
  await expect(catalog).toBeVisible();
  await page.getByRole("button", { name: "Ürünleri gizle", exact: true }).click();
  await expect(catalog).toBeHidden();
  await expect(packageScan).toBeFocused();
  await packageScan.fill("Terazi"); // Manual name search reveals results without an extra click.
  await expect(catalog).toBeVisible();
  await page.getByRole("button", { name: "Aramayı temizle" }).click();
  await page.getByLabel("Barkodsuz ürünler", {exact:true}).check();
  await page.getByRole("region", {name:"Favori ürünler"}).getByRole("button", {name:/Terazi ürünü/}).click();
  await expect(page.getByRole("dialog", {name:"Hızlı ürün miktarı"})).toBeVisible();
  await page.getByLabel("Hızlı miktar", {exact:true}).fill("0.5");
  await page.getByRole("button", {name:"Sepete ekle",exact:true}).click();
  await expect(page.getByLabel("Terazi ürünü miktarı")).toHaveValue("0.5");
  await page.getByRole("button", {name:/Tam tutar:/}).click();
  await expect(page.getByLabel("Alınan nakit")).toHaveValue("20.00");
  await page.getByRole("button", {name:"Son eklemeyi geri al",exact:true}).click();
  await expect(page.getByLabel("Terazi ürünü miktarı")).toHaveCount(0);
  await page.getByLabel("Barkodsuz ürünler", {exact:true}).uncheck();
  await page.getByRole("button", {name:"Borç tahsil et",exact:true}).click();
  await page.getByLabel("Tahsilat müşterisi ara").fill("Örnek");
  await page.getByRole("dialog", {name:"Hızlı borç tahsilatı"}).getByRole("button", {name:/Örnek Müşteri/}).click();
  await page.getByLabel("Tahsilat tutarı", {exact:true}).fill("5");
  await page.getByRole("button", {name:"Tahsilatı kaydet",exact:true}).click();
  await expect(page.getByText("Tahsilat tamamlandı.", {exact:true})).toBeVisible();
  await page.getByRole("dialog", {name:"Hızlı borç tahsilatı"}).getByRole("button", {name:"Kapat",exact:true}).click();
  await page.getByRole("button", { name: "Yeni satış sekmesi", exact: true }).click();
  await expect(page.getByRole("group", { name: "Açık satışlar" }).locator("button[aria-pressed]")).toHaveCount(1);
  const scan = page.getByPlaceholder("Ürün adı yaz veya barkod okut...");
  await scan.fill("1234567890123");
  await scan.press("Enter");
  await page.getByLabel("Örnek ürün miktarı").fill("7");
  await page.getByLabel("Örnek ürün miktarı").blur();
  await mixed.click();
  const cashSplit = page.getByLabel("Nakit ödeme tutarı", { exact: true });
  const cardSplit = page.getByLabel("Kart ödeme tutarı", { exact: true });
  const creditSplit = page.getByLabel("Veresiye ödeme tutarı", { exact: true });
  await cashSplit.fill("30");
  await expect(cardSplit).toHaveValue("57.50");
  await expect(creditSplit).toHaveValue("0.00");
  await cardSplit.fill("5");
  await expect(creditSplit).toHaveValue("52.50");
  await expect(page.getByText("Veresiye müşterisi", { exact: true })).toBeVisible();
  await creditSplit.fill("10");
  await expect(cardSplit).toHaveValue("47.50");
  await cashSplit.fill("29");
  await cashSplit.fill("30");
  await expect(cardSplit).toHaveValue("57.50");
  await expect(creditSplit).toHaveValue("0.00");
  await cardSplit.fill("5");
  await page.getByText("İndirim ve vergi ayrıntıları", {exact:true}).click();
  await page.getByLabel("İndirim").fill("2.50");
  await expect(creditSplit).toHaveValue("50.00");
  await page.getByLabel("İndirim").fill("0");
  await expect(creditSplit).toHaveValue("52.50");
  await page.getByText(/^Sepet adı ve notu/).click();
  await page.getByLabel("Satış adı", { exact: true }).fill("Ali'nin sepeti");
  await page.getByLabel("Satış notu").fill("Müşteri alışverişe devam ediyor");
  await page.getByRole("button", { name: "Satışı beklet", exact: true }).click();
  await expect(page.getByRole("group", { name: "Açık satışlar" }).locator("button[aria-pressed]")).toHaveCount(2);
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveCount(0);
  await expect(page.getByText(/^Stok: 3 /)).toBeVisible();
  expect(await page.evaluate(() => window.SinglePosTest.operations())).toEqual([]);
  await page.keyboard.press("Control+Alt+ArrowLeft");
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveValue("7");
  await expect(page.getByText(/^Stok: 10 adet/)).toBeVisible();
  await page.keyboard.press("Control+Alt+ArrowRight");
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveCount(0);
  await scan.fill("1234567890123");
  await scan.press("Enter");
  await page.getByLabel("Alınan nakit").fill("20");
  await expect.poll(() => page.evaluate(async () => {
    const workspace = (await window.SinglePosTest.drafts())[0];
    return workspace.drafts.map((draft) => draft.items[0]?.quantity);
  })).toEqual([7, 1]);
  await page.reload();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => window.SinglePosTest.mount());
  await expect(page.getByRole("group", { name: "Açık satışlar" }).locator("button[aria-pressed]")).toHaveCount(2);
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveValue("1");
  await expect(page.getByLabel("Alınan nakit")).toHaveValue("20");
  await page.getByRole("button", {name:"Son eklemeyi geri al",exact:true}).click();
  await scan.fill("PACK002"); await scan.press("Enter");
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveValue("2");
  await expect(catalog).toBeHidden();
  await catalogToggle.click();
  await page.getByText("İndirim ve vergi ayrıntıları", {exact:true}).click();
  await page.getByRole("button", { name: "Kampanya hesapla", exact: true }).click();
  await expect(page.getByRole("button", { name: "Kampanyayı kaldır", exact: true })).toBeVisible();
  await expect(page.getByText("İndirim sonrası ara toplam (KDV hariç)", { exact: true }).locator("..")).toContainText("16,67");
  await context.setOffline(true);
  await expect(card).toBeDisabled();
  await expect(mixed).toBeDisabled();
  await page.getByLabel("Alınan nakit").fill("30");
  await page.getByRole("button", { name: "Satışı tamamla", exact: true }).dblclick();
  await expect.poll(() => page.evaluate(() => window.SinglePosTest.operations())).toMatchObject([
    { payload: { paymentMethod: "CASH", items: [{ productId: "product-a", quantity: 2 }],
      financialSnapshot: { discountTotal: "5.00", total: "20.00", campaign: { token: "simulated-signed-offer" } } }, status: "PENDING" },
  ]);
  await expect(page.getByRole("group", { name: "Açık satışlar" }).locator("button[aria-pressed]")).toHaveCount(1);
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveValue("7");
  await expect(page.getByLabel("Satış adı", { exact: true })).toHaveValue("Ali'nin sepeti");
  await expect(page.getByLabel("Satış notu")).toHaveValue("Müşteri alışverişe devam ediyor");
  await expect(cashSplit).toHaveValue("30");
  await expect(cardSplit).toHaveValue("5");
  await expect(creditSplit).toHaveValue("52.50");
  await expect(page.getByText(/^Stok: 8 /)).toBeVisible();
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.getByRole("button", { name: "Ali'nin sepeti sepetini kapat", exact: true }).click();
  await expect(page.getByRole("group", { name: "Açık satışlar" }).locator("button[aria-pressed]")).toHaveCount(1);
  await expect(page).toHaveURL("http://localhost:3198/sales");
  await page.getByRole("button", { name: "Veresiye", exact: true }).click();
  await page.getByPlaceholder("Müşteri adının en az 2 harfini yazın").fill("Örnek");
  await page.getByRole("button", { name: "Örnek Müşteri", exact: true }).click();
  await expect(page.getByText(/Tahmini borç.*1250.00 TL/)).toBeVisible();
  await page.getByRole("button", { name: "Satışı tamamla", exact: true }).click();
  await expect.poll(() => page.evaluate(async () =>
    (await window.SinglePosTest.operations()).map((op) => op.payload.paymentMethod))).toEqual(["CASH", "CREDIT"]);
  await context.setOffline(false);
  await expect(card).toBeEnabled();
  await expect(mixed).toBeEnabled();
  await expect(page).toHaveURL("http://localhost:3198/sales");
  await scan.fill("1234567890123");
  await scan.press("Enter");
  await page.getByLabel("Alınan nakit").fill("20");
  await page.getByRole("button", { name: "Satışı tamamla", exact: true }).click();
  await expect(page.getByRole("button", { name: "Önceki satışın sonucunu doğrula", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(async () =>
    (await window.SinglePosTest.drafts())[0].drafts[0].status)).toBe("UNCERTAIN");
  await page.reload();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => window.SinglePosTest.mount());
  await expect(page.getByRole("button", { name: "Önceki satışın sonucunu doğrula", exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(card).toBeDisabled();
  await expect(page.getByRole("button", { name: "Satışı tamamla", exact: true })).toBeDisabled();
  expect(await page.evaluate(async () => (await window.SinglePosTest.operations()).length)).toBe(2);
  await page.reload();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => window.SinglePosTest.mount("user-b"));
  await expect(page.getByRole("group", { name: "Açık satışlar" }).locator("button[aria-pressed]")).toHaveCount(1);
  await expect(page.getByLabel("Örnek ürün miktarı")).toHaveCount(0);
  await expect(page.getByLabel("Satış notu")).toHaveValue("");
});
