import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import type { Prisma } from "@/generated/prisma/client";
import { pricingPreview, recommendedGrossPrice } from "@/lib/pricing-preview";

export const BULK_PRICE_LIMIT = 20_000;
export const BULK_PRICE_SELECTION_LIMIT = 100;
const MAX_PRICE = new Decimal("9999999999.99");

export type BulkPricingInput = {
  category: string;
  supplier: string;
  mode: string;
  percent: string;
  rounding: string;
  all?: string;
  ids?: string[];
  minPrice?: string;
  maxPrice?: string;
};

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 120;
}

function filterPrice(value: string) {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) throw new Error("INVALID_BULK_PRICE");
  const price = new Decimal(value);
  if (price.gt(MAX_PRICE)) throw new Error("INVALID_BULK_PRICE");
  return price;
}

export function validateBulkPricingInput(input: BulkPricingInput) {
  if (!input || typeof input.category !== "string" || typeof input.supplier !== "string"
    || input.category.length > 120 || input.supplier.length > 120
    || (input.all !== undefined && input.all !== "" && input.all !== "1")
    || (input.ids !== undefined && (!Array.isArray(input.ids) || input.ids.length > BULK_PRICE_SELECTION_LIMIT || input.ids.some(id => !validId(id))))
    || (input.minPrice !== undefined && typeof input.minPrice !== "string")
    || (input.maxPrice !== undefined && typeof input.maxPrice !== "string")
    || !["change", "amount", "margin"].includes(input.mode)
    || typeof input.percent !== "string"
    || !(input.mode === "amount" ? /^-?\d{1,10}(\.\d{1,2})?$/ : /^-?\d{1,3}(\.\d{1,2})?$/).test(input.percent)
    || !["0.01", "0.05", "0.10", "0.50", "1.00"].includes(input.rounding)) throw new Error("INVALID_BULK_PRICE");

  const ids = [...new Set(input.ids ?? [])].sort();
  const minPrice = input.minPrice ? filterPrice(input.minPrice) : undefined;
  const maxPrice = input.maxPrice ? filterPrice(input.maxPrice) : undefined;
  if (minPrice && maxPrice && minPrice.gt(maxPrice)) throw new Error("INVALID_BULK_PRICE");
  // An empty filter is not an implicit authorization to reprice the entire catalog.
  if (!input.category && !input.supplier && !ids.length && !minPrice && !maxPrice && input.all !== "1") {
    throw new Error("INVALID_BULK_PRICE");
  }
  const value = new Decimal(input.percent);
  if ((input.mode === "change" && value.lte(-100))
    || (input.mode === "margin" && (value.lt(0) || value.gte(100)))) throw new Error("INVALID_BULK_PRICE");

  return {
    input: { ...input, ids },
    value, minPrice, maxPrice,
  };
}

export async function bulkPricePreview(tx: Prisma.TransactionClient, storeId: string, raw: BulkPricingInput) {
  const { input, value, minPrice, maxPrice } = validateBulkPricingInput(raw);
  const products = await tx.product.findMany({
    where: {
      storeId, active: true,
      ...(input.category ? { categoryId: input.category } : {}),
      ...(input.supplier ? { purchaseItems: { some: { purchase: { storeId, supplierId: input.supplier } } } } : {}),
      ...(input.ids.length ? { id: { in: input.ids } } : {}),
      ...(minPrice || maxPrice ? {
        salePrice: { ...(minPrice ? { gte: minPrice.toString() } : {}), ...(maxPrice ? { lte: maxPrice.toString() } : {}) },
      } : {}),
    },
    select: { id: true, name: true, salePrice: true, purchasePrice: true, vatRate: true, updatedAt: true, inventory: { select: { storeId: true, averageCost: true } } },
    orderBy: { id: "asc" }, take: BULK_PRICE_LIMIT + 1,
  });
  if (products.length > BULK_PRICE_LIMIT) throw new Error("BULK_PRICE_TOO_MANY");

  const step = new Decimal(input.rounding);
  const rows = products.map(product => {
    const averageCost = product.inventory?.storeId === storeId ? product.inventory.averageCost?.toString() ?? null : null;
    const cost = averageCost ?? product.purchasePrice.toString();
    const previous = product.salePrice.toFixed(2);
    const vat = product.vatRate.toFixed(2);
    const candidate = input.mode === "margin"
      ? recommendedGrossPrice(cost, vat, value.toString(), "margin")
      : input.mode === "amount"
        ? new Decimal(previous).plus(value).toString()
        : new Decimal(previous).mul(value.div(100).plus(1)).toString();
    const rounded = candidate === null ? null : new Decimal(candidate).div(step).ceil().mul(step);
    const next = rounded?.gt(0) && rounded.lte(MAX_PRICE) ? rounded.toFixed(2) : null;
    const oldMargin = pricingPreview(cost, previous, vat)?.margin?.toFixed(2) ?? null;
    const newMargin = next ? pricingPreview(cost, next, vat)?.margin?.toFixed(2) ?? null : null;
    const change = next && new Decimal(previous).gt(0)
      ? new Decimal(next).minus(previous).div(previous).mul(100).toFixed(2)
      : null;
    return {
      id: product.id, name: product.name, previous, next,
      purchasePrice: product.purchasePrice.toFixed(2), averageCost,
      cost, vat, updatedAt: product.updatedAt.toISOString(), oldMargin, newMargin, change,
    };
  });
  return { rows, fingerprint: createHash("sha256").update(JSON.stringify({ storeId, input, rows })).digest("hex") };
}
