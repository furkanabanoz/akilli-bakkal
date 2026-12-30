
import Link from "next/link";
import { Package2 } from "lucide-react";

import { requireUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { readCardTerminalConfiguration } from "@/lib/card-terminal-store";

import PosTerminal from "./pos-terminal";
import { readPosFavorites } from "@/lib/pos-favorites";
import { productBarcodeCatalog } from "@/lib/product-barcodes";

export const dynamic = "force-dynamic";

export default async function SalesPage() {
  const user = await requireUser();
  const [favorites, terminal] = await Promise.all([readPosFavorites(user.storeId), readCardTerminalConfiguration(user.storeId)]);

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
    <main data-ui-page="pos" className="flex min-h-screen flex-col bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-[1800px] flex-1 flex-col px-3 py-3 sm:px-5 lg:px-6">
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 pt-1">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Satış noktası
            </h1>
          </div>
          <div className="flex items-center gap-2 rounded-md bg-muted px-2.5 py-1.5 text-xs text-muted-foreground">
            <Package2 size={15} aria-hidden="true" />
            <span className="font-medium tabular-nums">{products.length.toLocaleString("tr-TR")} aktif ürün</span>
          </div>
          {(user.role === "OWNER" || user.role === "MANAGER") && <Link href="/sales/payment-terminal" className="rounded-lg border px-3 py-2 text-sm font-semibold hover:bg-muted">Cihaz ve ödeme kurulumu</Link>}
        </header>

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
            cardTerminal={terminal?.enabled ? terminal : null}
          />
        </section>
      </div>
    </main>
  );
}
