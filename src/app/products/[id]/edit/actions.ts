
"use server";

import { Prisma, ProductUnit } from "@/generated/prisma/client";
import { redirect } from "next/navigation";

import { requireRole } from "@/lib/auth-guard";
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

const validUnits = Object.values(ProductUnit);

export async function updateProduct(
  productId: string,
  formData: FormData,
) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const storeId = user.storeId;

  const editUrl = `/products/${encodeURIComponent(productId)}/edit`;

  if (!productId || productId.length > 200) {
    redirect("/products?error=notfound");
  }

  const name = getText(formData, "name");
  const barcode = getText(formData, "barcode");
  const categoryId = getText(formData, "categoryId");
  const unitValue = getText(formData, "unit");

  const purchasePrice = getNumber(formData, "purchasePrice");
  const salePrice = getNumber(formData, "salePrice");
  const vatRate = getNumber(formData, "vatRate");
  const minStock = getNumber(formData, "minStock");

  const invalid =
    name.length < 2 ||
    name.length > 150 ||
    (barcode.length > 0 &&
      (barcode.length < 3 || barcode.length > 100)) ||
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

  if (barcode) {
    const existingBarcode = await prisma.productBarcode.findFirst({
      where: {
        barcode,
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

      const primaryBarcode = product.barcodes[0];

      if (barcode) {
        if (primaryBarcode) {
          const updated = await tx.productBarcode.updateMany({
            where: {
              id: primaryBarcode.id,
              productId,
              storeId,
            },
            data: { barcode },
          });

          if (updated.count !== 1) {
            throw new Error("PRODUCT_NOT_FOUND");
          }
        } else {
          await tx.productBarcode.create({
            data: {
              barcode,
              productId,
              storeId,
            },
          });
        }
      } else if (primaryBarcode) {
        await tx.productBarcode.deleteMany({
          where: {
            id: primaryBarcode.id,
            productId,
            storeId,
          },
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
