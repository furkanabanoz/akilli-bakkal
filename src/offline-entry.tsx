import { createRoot } from "react-dom/client";
import PosTerminal from "./app/(workspace)/sales/pos-terminal";
import { getOfflineProducts, getOfflineCashSession } from "./lib/offline/catalog";
import { getOfflineDb } from "./lib/offline/db";
import { getOfflineDeviceId } from "./lib/offline/device";
import { readPreparedPosSession } from "./lib/offline/recovery-session";

const root = document.getElementById("offline-pos");
if (!root) throw new Error("Offline POS root is missing");
const app = createRoot(root);
async function openOfflinePos() {
  try {
    const prepared = await readPreparedPosSession();
    const scope = prepared?.scope;
    if (!scope || scope.deviceId !== getOfflineDeviceId()) throw Error("NOT_PREPARED");
    const [cached, cashSession, favorites] = await Promise.all([
      getOfflineProducts(scope), getOfflineCashSession(scope), getOfflineDb().posFavorites.get(scope.storeId),
    ]);
    if (!cashSession) throw Error("NO_CACHED_CASH_SESSION");
    const products = cached.filter((product) => product.active).map((product) => ({
      id: product.id, name: product.name, price: Number(product.salePrice),
      stock: Number(product.quantity), barcode: product.barcodes[0] ?? "",
      allBarcodes: product.barcodes, packageBarcodes: product.packageBarcodes ?? [],
      category: product.categoryName ?? "Kategorisiz",
      unit: product.unit as "PIECE" | "KG" | "GRAM" | "LITER" | "METER", vatRate: Number(product.vatRate),
    }));
    app.render(<main className="mx-auto min-h-screen max-w-[1800px] bg-background p-3 text-foreground sm:p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <h1 className="font-bold">Akıllı Bakkal · Çevrimdışı satış</h1>
        <span className="text-xs">Önceden hazırlanmış yerel oturum · Son hazırlık: {prepared.preparedAt ? new Date(prepared.preparedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) : "—"}</span>
      </header>
      <PosTerminal storeId={scope.storeId} userId={scope.userId} products={products}
        favoriteIds={favorites?.productIds ?? []} offlineShell
        onReturnOnline={() => window.location.replace("/sales")} />
    </main>);
  } catch {
    app.render(<main className="mx-auto max-w-lg space-y-4 p-6 text-foreground">
      <h1 className="text-xl font-bold">Offline satış henüz hazırlanmadı</h1>
      <p>Bu tarayıcıda önce online giriş yapın ve açık kasa ile satış ekranını açarak yerel kataloğu hazırlayın. PIN veya cihaz eşleştirmesi gerekmez.</p>
      <p>Önceden kayıtlı sepetler ve satış kuyrukları silinmedi.</p>
      <a className="inline-block rounded bg-emerald-700 px-4 py-2 text-white" href="/sales">Online satış ekranını aç</a>
    </main>);
  }
}
void openOfflinePos();
