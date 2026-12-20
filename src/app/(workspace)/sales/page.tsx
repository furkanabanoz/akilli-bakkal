
import { Package2 } from "lucide-react";

import { requireUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

import PosTerminal from "./pos-terminal";
import { readPosFavorites } from "@/lib/pos-favorites";
import { productBarcodeCatalog } from "@/lib/product-barcodes";

export const dynamic = "force-dynamic";

export default async function SalesPage() {
  const user = await requireUser();
  const favorites = await readPosFavorites(user.storeId);

  const products = await prisma.product.findMany({
    where: {
      storeId: user.storeId,
      active: true,
    },
    select: {
      id: true,
      name: true,
      salePrice: true,
      unit: true,
      vatRate: true,
      inventory: {
        select: {
          quantity: true,
          storeId: true,
        },
      },
      barcodes: {
        where: { storeId: user.storeId },
        select: {
          barcode: true,
          package: true,
        },
        orderBy: {
          createdAt: "asc",
        },
      },
      category: {
        select: {
          name: true,
            storeId: true,
        },
      },
    },
    orderBy: {
      name: "asc",
    },
  });

  const posProducts = products.map((product) => {
    const barcodeData = productBarcodeCatalog(product.barcodes, { storeId: user.storeId, productId: product.id, unit: product.unit });
    return {
    id: product.id,
    name: product.name,
    price: Number(product.salePrice),
    stock: Number(product.inventory?.storeId === user.storeId ? product.inventory.quantity : 0),
    barcode: barcodeData.barcodes[0] ?? "",
    allBarcodes: barcodeData.barcodes,
    packageBarcodes: barcodeData.packageBarcodes,
    category: product.category?.storeId === user.storeId ? product.category.name : "Kategorisiz",
    unit: product.unit,
    vatRate: Number(product.vatRate),
    };
  });

  return (
    <main className="flex min-h-screen flex-col bg-background text-foreground">


      <div className="mx-auto flex w-full max-w-[1800px] flex-1 flex-col px-3 py-4 sm:px-5 sm:py-5 lg:px-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-800">
              Satış noktası
            </h1>
            <p className="hidden sm:block mt-0.5 text-sm text-slate-500">
              Ürünleri seçin, sepetinizi hazırlayın ve ödemeyi tamamlayın.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
            <Package2 size={17} className="text-emerald-600" />
            <span className="text-sm font-semibold tabular-nums text-slate-800">
              {products.length}
            </span>
            <span className="text-xs text-slate-500">Aktif ürün</span>
          </div>
        </div>

        <section
          aria-label="Satış terminali"
          className="min-w-0 flex-1"
        >
          <PosTerminal
            key={`${user.storeId}:${user.id}`}
            products={posProducts}
            storeId={user.storeId}
            userId={user.id}
            canManageFavorites={user.role === "OWNER" || user.role === "MANAGER"}
            canCollect={user.role === "OWNER" || user.role === "MANAGER"}
            favoriteIds={favorites.productIds}
            favoritesAvailable={favorites.available}
          />
        </section>
      </div>
    </main>
  );
}
