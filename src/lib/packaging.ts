import Decimal from "decimal.js";
import { calculatePurchaseLine } from "./accounting/purchase-calculator";

const D = Decimal.clone({ precision: 40 });
const MAX_STOCK = new D("999999999.999");
const MAX_MONEY = new D("9999999999.99");

export function packageFactor(raw: string, baseUnit: string) {
  const normalized = raw.trim().replace(",", ".");
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(normalized)) throw new Error("PACKAGE_INVALID_FACTOR");
  const factor = new D(normalized);
  if (!factor.isFinite() || factor.lte(0) || factor.gt(10000) || (baseUnit === "PIECE" && !factor.isInteger())) throw new Error("PACKAGE_INVALID_FACTOR");
  return factor;
}

export function packageBaseQuantity(count: string, factor: string, baseUnit: string) {
  const normalized = count.trim().replace(",", ".");
  if (!/^\d{1,9}(?:\.0{1,3})?$/.test(normalized)) throw new Error("PACKAGE_INVALID_COUNT");
  const packages = new D(normalized);
  if (packages.lte(0)) throw new Error("PACKAGE_INVALID_COUNT");
  const quantity = packages.mul(packageFactor(factor, baseUnit));
  if (quantity.gt(MAX_STOCK) || quantity.decimalPlaces() > 3) throw new Error("PACKAGE_STOCK_LIMIT");
  return quantity;
}

export function calculatePackagePurchase(input: {
  count: string; factor: string; baseUnit: string; packageUnitCost: string;
  vatRate: string; priceIncludesVat: boolean; discountAmount: string;
}) {
  const factor = packageFactor(input.factor, input.baseUnit);
  const count = input.count.trim().replace(",", ".");
  const quantity = packageBaseQuantity(input.count, input.factor, input.baseUnit);
  const packageCost = new D(input.packageUnitCost.trim().replace(",", "."));
  if (!packageCost.isFinite() || packageCost.lte(0) || packageCost.gt(MAX_MONEY) || packageCost.decimalPlaces() > 2) throw new Error("PACKAGE_INVALID_PRICE");
  const baseUnitCost = packageCost.div(factor).toDecimalPlaces(6, D.ROUND_HALF_UP);
  if (baseUnitCost.gt(MAX_MONEY) || baseUnitCost.lte(0)) throw new Error("PACKAGE_INVALID_PRICE");
  // Calculate tax/discount from the entered package price, never a prematurely rounded base price.
  const original = calculatePurchaseLine({ quantity: count, unitCost: packageCost, vatRate: input.vatRate.trim().replace(",", "."),
    priceIncludesVat: input.priceIncludesVat, discountAmount: input.discountAmount.trim().replace(",", ".") });
  return { ...original, quantity, unitCost: baseUnitCost,
    netUnitCost: original.netAmount.div(quantity).toDecimalPlaces(6, Decimal.ROUND_HALF_UP),
    packageQuantity: new D(count), packageUnitCost: packageCost, packageFactor: factor };
}
