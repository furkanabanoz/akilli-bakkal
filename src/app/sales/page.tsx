
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import Link from "next/link";
import { ArrowLeft, ShoppingCart } from "lucide-react";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import LogoutButton from "@/components/logout-button";
import PosTerminal from "./pos-terminal";

export const dynamic = "force-dynamic";

export default async function SalesPage() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id || !session.user.storeId) {
    redirect("/login");
  }

  const products = await prisma.product.findMany({
    where: {
      storeId: session.user.storeId,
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
    <main className="min-h-screen bg-[#f7f8fa] text-[#202923]">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            aria-label="Ana sayfaya dön"
            className="rounded-xl border border-gray-200 p-2 hover:bg-gray-50"
          >
            <ArrowLeft size={19} />
          </Link>

          <div>
            <h1 className="text-xl font-bold">Satış noktası</h1>
            <p className="mt-1 text-sm text-gray-500">
              Ürünleri sepete ekle ve satışı tamamla.
            </p>
          </div>
        </div>

        <LogoutButton />
      </header>

      <div className="mx-auto max-w-7xl p-4 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
            <ShoppingCart size={22} />
          </span>

          <div>
            <h2 className="font-semibold">Yeni satış</h2>
            <p className="text-sm text-gray-500">
              {products.length} aktif ürün
            </p>
          </div>
        </div>

        <PosTerminal products={posProducts} />
      </div>
    </main>
  );
}
