
import "server-only";

import { prisma } from "@/lib/prisma";

export async function getDashboardData() {
  const [productCount, activeProductCount, inventoryCount, lowStockItems] =
    await Promise.all([
      prisma.product.count(),
      prisma.product.count({
        where: { active: true },
      }),
      prisma.inventory.count(),
      prisma.inventory.findMany({
        where: {
          product: { active: true },
        },
        include: {
          product: {
            include: {
              category: true,
            },
          },
        },
        orderBy: {
          updatedAt: "desc",
        },
      }),
    ]);

 const criticalStock = lowStockItems.filter(
  (item) =>
    Number(item.quantity) <= Number(item.product.minStock),
);

  return {
    productCount,
    activeProductCount,
    inventoryCount,
    criticalStockCount: criticalStock.length,
    lowStockItems: criticalStock.map((item) => ({
      id: item.id,
      name: item.product.name,
      category: item.product.category?.name ?? "Kategorisiz",
      quantity: Number(item.quantity),
      minimum: Number(item.product.minStock),
    })),
  };
}
