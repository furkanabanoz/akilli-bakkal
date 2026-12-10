
"use server";

import { Prisma, ProductUnit } from "@/generated/prisma/client";
import { redirect } from "next/navigation";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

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

const validUnits = Object.values(ProductUnit);

export async function updateProduct(
  productId: string,
  formData: FormData,
) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  const storeId = user.storeId;

  const editUrl = `/products/${encodeURIComponent(productId)}/edit`;

  if (!productId || productId.length > 200) {
    redirect("/products?error=notfound");
  }

  const name = getText(formData, "name");
  const barcodes = getBarcodes(formData);
  const categoryId = getText(formData, "categoryId");
  const unitValue = getText(formData, "unit");

  const purchasePrice = getNumber(formData, "purchasePrice");
  const salePrice = getNumber(formData, "salePrice");
  const vatRate = getNumber(formData, "vatRate");
  const minStock = getNumber(formData, "minStock");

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
    !validUnits.includes(unitValue as ProductUnit) ||
    purchasePrice < 0 ||
    salePrice <= 0 ||
    vatRate < 0 ||
    vatRate > 100 ||
    minStock < 0 ||
    purchasePrice > 9999999999.99 ||
    salePrice > 9999999999.99 ||
    minStock > 999999999.999;

  if (invalid) {
    redirect(`${editUrl}?error=validation`);
  }

  const unit = unitValue as ProductUnit;

  const product = await prisma.product.findFirst({
    where: {
      id: productId,
      storeId,
    },
    select: {
      id: true,
      barcodes: {
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
        select: {
          id: true,
          barcode: true,
        },
      },
    },
  });

  if (!product) {
    redirect("/products?error=notfound");
  }

  if (categoryId) {
    const category = await prisma.category.findFirst({
      where: {
        id: categoryId,
        storeId,
      },
      select: { id: true },
    });

    if (!category) {
      redirect(`${editUrl}?error=category`);
    }
  }

  if (barcodes.length > 0) {
    const existingBarcode = await prisma.productBarcode.findFirst({
      where: {
        barcode: { in: barcodes },
        storeId,
        productId: {
          not: productId,
        },
      },
      select: { id: true },
    });

    if (existingBarcode) {
      redirect(`${editUrl}?error=barcode`);
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      const result = await tx.product.updateMany({
        where: {
          id: productId,
          storeId,
        },
        data: {
          name,
          purchasePrice,
          salePrice,
          vatRate,
          minStock,
          categoryId: categoryId || null,
          unit,
        },
      });

      if (result.count !== 1) {
        throw new Error("PRODUCT_NOT_FOUND");
      }

      await tx.productBarcode.deleteMany({
        where: { productId, storeId },
      });

      if (barcodes.length > 0) {
        await tx.productBarcode.createMany({
          data: barcodes.map((barcode) => ({
            barcode,
            productId,
            storeId,
          })),
        });
      }
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      redirect(`${editUrl}?error=barcode`);
    }

    if (
      error instanceof Error &&
      error.message === "PRODUCT_NOT_FOUND"
    ) {
      redirect("/products?error=notfound");
    }

    console.error("Ürün güncelleme hatası:", error);
    redirect(`${editUrl}?error=save`);
  }

  redirect("/products?updated=1");
}
