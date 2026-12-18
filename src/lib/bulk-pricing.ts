import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import type { Prisma } from "@/generated/prisma/client";
import { recommendedGrossPrice } from "@/lib/pricing-preview";

export type BulkPricingInput = {
  category: string;
  supplier: string;
  mode: string;
  percent: string;
  rounding: string;
};

export async function bulkPricePreview(tx: Prisma.TransactionClient, storeId: string, input: BulkPricingInput) {
  if ((!input.category && !input.supplier) || !["change", "margin"].includes(input.mode)
    || !/^-?\d{1,3}(\.\d{1,2})?$/.test(input.percent)
    || !["0.01", "0.05", "0.10", "0.50", "1.00"].includes(input.rounding)) throw new Error("INVALID_BULK_PRICE");
  const percent = new Decimal(input.percent);
  if (percent.lte(-100) || (input.mode === "margin" && (percent.lt(0) || percent.gte(100)))) throw new Error("INVALID_BULK_PRICE");
  const products = await tx.product.findMany({
    where: {
      storeId, active: true,
      ...(input.category ? { categoryId: input.category } : {}),
      ...(input.supplier ? { purchaseItems: { some: { purchase: { storeId, supplierId: input.supplier } } } } : {}),
    },
    select: { id: true, name: true, salePrice: true, purchasePrice: true, vatRate: true, inventory: { select: { averageCost: true } } },
    orderBy: { id: "asc" }, take: 101,
  });
  if (products.length > 100) throw new Error("BULK_PRICE_TOO_MANY");
  const step = new Decimal(input.rounding);
  const rows = products.map(product => {
    const cost = product.inventory?.averageCost?.toString() ?? product.purchasePrice.toString();
    const candidate = input.mode === "margin"
      ? recommendedGrossPrice(cost, product.vatRate.toString(), percent.toString(), "margin")
      : new Decimal(product.salePrice.toString()).mul(percent.div(100).plus(1)).toString();
    const rounded = candidate === null ? null : new Decimal(candidate).div(step).ceil().mul(step);
    const next = rounded?.gt(0) && rounded.lte("9999999999.99") ? rounded.toFixed(2) : null;
    return { id: product.id, name: product.name, previous: product.salePrice.toFixed(2), next,
      purchasePrice: product.purchasePrice.toFixed(2), averageCost: product.inventory?.averageCost?.toString() ?? null,
      vat: product.vatRate.toFixed(2) };
  });
  return { rows, fingerprint: createHash("sha256").update(JSON.stringify({ storeId, input, rows })).digest("hex") };
}
