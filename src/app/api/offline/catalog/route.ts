import { readTenantAccess } from "@/lib/saas/tenant-access";
import { commercialWriteError } from "@/lib/saas/tenant-policy";
import { NextResponse } from "next/server";
import { productBarcodeCatalog } from "@/lib/product-barcodes";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { readPosFavorites } from "@/lib/pos-favorites";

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

  const access = await readTenantAccess(user.storeId);
  const accessError = commercialWriteError(access, "POS");
  if (accessError) return NextResponse.json({ error: accessError }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const storeId = user.storeId;
  const isCashier = user.role === "CASHIER";

  const [products, categories, customers, suppliers, cashSession] =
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
            select: { name: true, storeId: true },
          },
          inventory: {
            select: {
              quantity: true,
              storeId: true,
              averageCost: true,
              inventoryValue: true,
            },
          },
          barcodes: {
            where: { storeId },
            orderBy: [
              { createdAt: "asc" },
              { id: "asc" },
            ],
            select: { barcode: true, package: true },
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

      const customers = await tx.customer.findMany({
        where: {
          storeId,
          active: true,
        },
        select: {
          id: true,
          name: true,
          balance: true,
          creditLimit: true,
        },
        orderBy: { name: "asc" },
      });

      const suppliers = isCashier
        ? []
        : await tx.supplier.findMany({
            where: {
              storeId,
              active: true,
            },
            select: {
              id: true,
              name: true,
              phone: true,
              email: true,
              active: true,
              balance: true,
              updatedAt: true,
            },
            orderBy: { name: "asc" },
          });

      const cashSession = await tx.cashSession.findFirst({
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
      });

      return [
        products,
        categories,
        customers,
        suppliers,
        cashSession,
      ] as const;
    });

  return NextResponse.json(
    {
      ...await (async () => {
        const favorites = await readPosFavorites(storeId);
        return favorites.available ? { favoriteProductIds: favorites.productIds } : {};
      })(),
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      commercialWriteUntil: access.mode === "FULL" && access.source === "SUBSCRIPTION" ? access.writeUntil.toISOString() : null,

      scope: {
        storeId,
        userId: user.id,
        role: user.role,
      },

      products: products.map((product) => ({
        id: product.id,
        name: product.name,
        salePrice: product.salePrice.toString(),

        purchasePrice: isCashier
          ? null
          : product.purchasePrice.toString(),

        vatRate: product.vatRate.toString(),
        minStock: product.minStock.toString(),
        active: product.active,
        categoryId: product.category?.storeId === storeId ? product.categoryId : null,
        categoryName: product.category?.storeId === storeId ? product.category.name : null,
        unit: product.unit,

        quantity:
          product.inventory?.storeId === storeId ? product.inventory.quantity.toString() : "0",

        averageCost: isCashier || product.inventory?.storeId !== storeId
          ? null
          : product.inventory?.averageCost?.toString() ?? null,

        inventoryValue: isCashier || product.inventory?.storeId !== storeId
          ? null
          : product.inventory?.inventoryValue?.toString() ?? null,

        ...productBarcodeCatalog(product.barcodes, { storeId, productId: product.id, unit: product.unit }),

        updatedAt: product.updatedAt.toISOString(),
      })),

      categories: categories.map((category) => ({
        id: category.id,
        name: category.name,
        updatedAt: category.updatedAt.toISOString(),
      })),

      customers: customers.map((customer) => ({
        id: customer.id,
        name: customer.name,
        balance: customer.balance.toFixed(2),
        creditLimit: customer.creditLimit?.toFixed(2) ?? null,
      })),

      suppliers: suppliers.map((supplier) => ({
        id: supplier.id,
        name: supplier.name,
        phone: supplier.phone,
        email: supplier.email,
        active: supplier.active,
        balance: supplier.balance.toString(),
        updatedAt: supplier.updatedAt.toISOString(),
      })),

      cashSession: cashSession
        ? {
            id: cashSession.id,
            openingAmount: cashSession.openingAmount.toString(),
            openedAt: cashSession.openedAt.toISOString(),
            activityVersion: cashSession.activityVersion,
          }
        : null,
    },
    {
      headers: {
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
      },
    },
  );
}
