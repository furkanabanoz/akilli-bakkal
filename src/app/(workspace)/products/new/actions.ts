"use server";

import { assertCommercialQuota } from "@/lib/saas/tenant-access";


import { Prisma } from "@/generated/prisma/client";
import { redirect } from "next/navigation";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { requireOperationalAccounting } from "@/lib/accounting/status";

const PRODUCT_UNITS = ["PIECE", "KG", "GRAM", "LITER", "METER"] as const;

type ProductUnit = (typeof PRODUCT_UNITS)[number];

function getText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function getNumber(formData: FormData, key: string): number | null {
  const value = getText(formData, key);

  if (!value) return null;

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function getBarcodes(formData: FormData) {
  const raw = getText(formData, "barcodes") || getText(formData, "barcode");
  return raw
    .split(/[\n,;]+/)
    .map((barcode) => barcode.trim())
    .filter(Boolean);
}

export async function createProduct(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products/new");
  const storeId = user.storeId;

  const name = getText(formData, "name");
  const barcodes = getBarcodes(formData);
  const categoryId = getText(formData, "categoryId");
  const rawUnit = getText(formData, "unit");

  const unit: ProductUnit = PRODUCT_UNITS.includes(rawUnit as ProductUnit)
    ? (rawUnit as ProductUnit)
    : "PIECE";

  const purchasePrice = getNumber(formData, "purchasePrice");
  const salePrice = getNumber(formData, "salePrice");
  const vatRate = getNumber(formData, "vatRate");
  const minStock = getNumber(formData, "minStock");
  const quantity = getNumber(formData, "quantity");

  const invalid =
    name.length < 2 ||
    name.length > 150 ||
    barcodes.length > 20 ||
    new Set(barcodes).size !== barcodes.length ||
    barcodes.some((barcode) => barcode.length < 3 || barcode.length > 100) ||
    purchasePrice === null ||
    salePrice === null ||
    vatRate === null ||
    minStock === null ||
    quantity === null ||
    purchasePrice < 0 ||
    salePrice <= 0 ||
    vatRate < 0 ||
    vatRate > 100 ||
    minStock < 0 ||
    quantity < 0 ||
    purchasePrice > 9999999999.99 ||
    salePrice > 9999999999.99 ||
    minStock > 999999999.999 ||
    quantity > 999999999.999;

  if (invalid) {
    redirect("/products/new?error=validation");
  }

  if (categoryId) {
    const category = await prisma.category.findFirst({
      where: { id: categoryId, storeId },
      select: { id: true },
    });

    if (!category) {
      redirect("/products/new?error=category");
    }
  }

  if (barcodes.length > 0) {
    const existingBarcode = await prisma.productBarcode.findFirst({
      where: { barcode: { in: barcodes }, storeId },
      select: { id: true },
    });

    if (existingBarcode) {
      redirect("/products/new?error=barcode");
    }
  }

  // Aynı isimli ürün varsa, kullanıcı onay kutusunu işaretlemedikçe engelle.
  const confirmDuplicate = getText(formData, "confirmDuplicateName") === "on";

  if (!confirmDuplicate) {
    const sameName = await prisma.product.findFirst({
      where: {
        storeId,
        name: { equals: name, mode: "insensitive" },
      },
      select: { id: true },
    });

    if (sameName) {
      redirect(
        `/products/new?error=duplicate&name=${encodeURIComponent(name)}`,
      );
    }
  }

  let createdId = "";

  try {
    createdId = await prisma.$transaction(async (tx) => {
      const accounting = await requireOperationalAccounting(tx, storeId);
      await assertCommercialQuota(tx, storeId, "PRODUCT", 1);

      if (accounting.accountingStatus === "ACTIVE" && quantity > 0) {
        throw new Error("INITIAL_STOCK_REQUIRES_PURCHASE");
      }
      const product = await tx.product.create({
        data: {
          name,
          purchasePrice,
          salePrice,
          vatRate,
          minStock,
          unit,
          active: true,
          storeId,
          categoryId: categoryId || null,
        },
      });

      await tx.inventory.create({
        data: {
          productId: product.id,
          storeId,
          quantity,
          averageCost: accounting.accountingStatus === "ACTIVE" ? 0 : null,
          inventoryValue: accounting.accountingStatus === "ACTIVE" ? 0 : null,
        },
      });

      if (barcodes.length > 0) {
        await tx.productBarcode.createMany({
          data: barcodes.map((barcode) => ({
            barcode,
            productId: product.id,
            storeId,
          })),
        });
      }

      if (quantity > 0) {
        await tx.stockMovement.create({
          data: {
            productId: product.id,
            storeId,
            userId: user.id,
            type: "INITIAL",
            quantityChange: new Prisma.Decimal(quantity),
            stockBefore: new Prisma.Decimal(0),
            stockAfter: new Prisma.Decimal(quantity),
            note: "İlk ürün kaydı",
          },
        });
      }

      return product.id;
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("SAAS_")) redirect("/subscription-required?reason=" + (error.message === "SAAS_QUOTA_EXCEEDED" ? "quota" : error.message === "SAAS_MODULE_UNAVAILABLE" ? "module" : "access"));
    if (
      error instanceof Error &&
      error.message === "INITIAL_STOCK_REQUIRES_PURCHASE"
    ) {
      redirect("/products/new?error=initialStock");
    }

    if (
      error instanceof Error &&
      error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS"
    ) {
      redirect("/products/new?error=accountingTransition");
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      redirect("/products/new?error=barcode");
    }

    console.error("Ürün oluşturma hatası:", error);
    redirect("/products/new?error=save");
  }

  redirect(`/products/${createdId}?created=1`);
}