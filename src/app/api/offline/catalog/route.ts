import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401 },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      role: true,
      storeId: true,
      active: true,
      emailVerified: true,
      authVersion: true,
    },
  });

  if (
    !user ||
    !user.active ||
    !user.emailVerified ||
    user.authVersion !== session.user.authVersion ||
    user.storeId !== session.user.storeId
  ) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401 },
    );
  }

  const storeId = user.storeId;

  const [products, categories, cashSession] =
    await prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: {
          storeId,
          active: true,
        },
        select: {
          id: true,
          name: true,
          salePrice: true,
          purchasePrice: true,
          vatRate: true,
          minStock: true,
          active: true,
          categoryId: true,
          unit: true,
          updatedAt: true,
          category: {
            select: { name: true },
          },
          inventory: {
            select: {
              quantity: true,
              averageCost: true,
              inventoryValue: true,
              updatedAt: true,
            },
          },
          barcodes: {
            orderBy: [
              { createdAt: "asc" },
              { id: "asc" },
            ],
            select: { barcode: true },
          },
        },
        orderBy: { name: "asc" },
      });

      const categories = await tx.category.findMany({
        where: { storeId },
        select: {
          id: true,
          name: true,
          updatedAt: true,
        },
        orderBy: { name: "asc" },
      });

      const cashSession = user.role === "CASHIER"
        ? await tx.cashSession.findFirst({
            where: {
              storeId,
              closedAt: null,
            },
            select: {
              id: true,
              openingAmount: true,
              openedAt: true,
              activityVersion: true,
            },
          })
        : null;

      return [products, categories, cashSession] as const;
    });

  return NextResponse.json({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: {
      storeId,
      userId: user.id,
      role: user.role,
    },
    products: products.map((product) => ({
      id: product.id,
      name: product.name,
      salePrice: product.salePrice.toString(),
      purchasePrice: product.purchasePrice.toString(),
      vatRate: product.vatRate.toString(),
      minStock: product.minStock.toString(),
      active: product.active,
      categoryId: product.categoryId,
      categoryName: product.category?.name ?? null,
      unit: product.unit,
      quantity: product.inventory?.quantity.toString() ?? "0",
      averageCost:
        product.inventory?.averageCost?.toString() ?? null,
      inventoryValue:
        product.inventory?.inventoryValue?.toString() ?? null,
      barcodes: product.barcodes.map((item) => item.barcode),
      updatedAt: product.updatedAt.toISOString(),
    })),
    categories: categories.map((category) => ({
      id: category.id,
      name: category.name,
      updatedAt: category.updatedAt.toISOString(),
    })),
    cashSession: cashSession
      ? {
          id: cashSession.id,
          openingAmount: cashSession.openingAmount.toString(),
          openedAt: cashSession.openedAt.toISOString(),
          activityVersion: cashSession.activityVersion,
        }
      : null,
  });
}
