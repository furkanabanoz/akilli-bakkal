import Link from "next/link";
import { ArrowLeft, ShoppingCart, Package2 } from "lucide-react";

import { requireUser } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";
import PosTerminal from "./pos-terminal";

export const dynamic = "force-dynamic";

export default async function SalesPage() {
  const user = await requireUser();

  const products = await prisma.product.findMany({
    where: {
      storeId: user.storeId,
      active: true,
    },
    include: {
      inventory: {
        select: {
          quantity: true,
        },
      },
      barcodes: {
        select: {
          barcode: true,
        },
        orderBy: {
          createdAt: "asc",
        },
      },
      category: {
        select: {
          name: true,
        },
      },
    },
    orderBy: {
      name: "asc",
    },
  });

  const posProducts = products.map((product) => ({
    id: product.id,
    name: product.name,
    price: Number(product.salePrice),
    stock: Number(product.inventory?.quantity ?? 0),
    barcode: product.barcodes[0]?.barcode ?? "",
    category: product.category?.name ?? "Kategorisiz",
    unit: product.unit,
    vatRate: Number(product.vatRate),
  }));

  return (
    <main className="flex min-h-screen flex-col bg-[#f5f7f6] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1800px] items-center justify-between gap-4 px-3 py-3 sm:px-5 lg:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              aria-label="Ana sayfaya dön"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
            >
              <ArrowLeft size={19} />
            </Link>

            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm shadow-emerald-600/20">
              <ShoppingCart size={20} />
            </div>

            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight sm:text-lg">
                Satış noktası
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">
                Hızlı ve güvenli kasa işlemleri
              </p>
            </div>
          </div>

          <LogoutButton />
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1800px] flex-1 flex-col px-3 py-4 sm:px-5 sm:py-5 lg:px-7">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-800">
              Yeni satış
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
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
          <PosTerminal products={posProducts} />
        </section>
      </div>
    </main>
  );
}