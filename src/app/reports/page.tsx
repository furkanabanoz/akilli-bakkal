
import Link from "next/link";
import {
  ArrowLeft,
  ChartNoAxesCombined,
} from "lucide-react";

import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import ReportDashboard from "./report-dashboard";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const user = await requireRole(["OWNER", "MANAGER"]);

  const [sales, inventory] = await Promise.all([
    prisma.sale.findMany({
      where: {
        storeId: user.storeId,
      },
      include: {
        user: {
          select: {
            name: true,
          },
        },
        items: {
          select: {
            productName: true,
            quantity: true,
            lineTotal: true,
            unitCost: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    }),

    prisma.inventory.findMany({
      where: {
        storeId: user.storeId,
        product: {
          active: true,
        },
      },
      select: {
        quantity: true,
        product: {
          select: {
            name: true,
            purchasePrice: true,
            minStock: true,
          },
        },
      },
    }),
  ]);

  const reportSales = sales.map((sale) => ({
    id: sale.id,
    createdAt: sale.createdAt.toISOString(),
    total: Number(sale.total),
    paymentMethod: sale.paymentMethod,
    cashier: sale.user.name,
    items: sale.items.map((item) => ({
      productName: item.productName,
      quantity: Number(item.quantity),
      lineTotal: Number(item.lineTotal),
      unitCost:
        item.unitCost === null
          ? null
          : Number(item.unitCost),
    })),
  }));

  const reportInventory = inventory.map((item) => ({
    productName: item.product.name,
    quantity: Number(item.quantity),
    purchasePrice: Number(item.product.purchasePrice),
    minStock: Number(item.product.minStock),
  }));

  return (
    <main className="min-h-screen bg-[#f7f8fa] p-4 text-[#202923] sm:p-8">
      <div className="mx-auto max-w-[1500px] space-y-6">

        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              <ChartNoAxesCombined size={24} />
            </span>

            <div>
              <h1 className="text-2xl font-bold sm:text-3xl">
                Satış ve İşletme Raporları
              </h1>

              <p className="mt-1 text-sm text-gray-500">
                Ciro, kârlılık, ürün ve işletme performansı
              </p>
            </div>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium transition hover:bg-gray-50"
          >
            <ArrowLeft size={17} />
            Ana sayfa
          </Link>
        </header>

        <ReportDashboard
          sales={reportSales}
          inventory={reportInventory}
        />

      </div>
    </main>
  );
}
