import Decimal from "decimal.js";

type DecimalInput = Decimal | string | number;

type PurchaseLineInput = {
  quantity: DecimalInput;
  unitCost: DecimalInput;
  vatRate: DecimalInput;
  priceIncludesVat: boolean;
  discountAmount?: DecimalInput;
};

const MAX_AMOUNT = new Decimal("9999999999.99");

function decimal(value: DecimalInput) {
  const result = new Decimal(value);

  if (!result.isFinite() || result.isNegative()) {
    throw new Error("INVALID_PURCHASE_AMOUNT");
  }

  return result;
}

function money(value: Decimal) {
  return value.toDecimalPlaces(
    2,
    Decimal.ROUND_HALF_UP,
  );
}

export function calculatePurchaseLine(
  input: PurchaseLineInput,
) {
  const quantity = decimal(input.quantity);
  const unitCost = decimal(input.unitCost);
  const vatRate = decimal(input.vatRate);
  const discountAmount = decimal(input.discountAmount ?? 0);

  if (
    quantity.lte(0) ||
    quantity.decimalPlaces() > 3 ||
    unitCost.decimalPlaces() > 2 ||
    vatRate.gt(100) ||
    vatRate.decimalPlaces() > 2 ||
    discountAmount.decimalPlaces() > 2
  ) {
    throw new Error("INVALID_PURCHASE_LINE");
  }

  const subtotal = money(quantity.mul(unitCost));

  if (
    subtotal.gt(MAX_AMOUNT) ||
    discountAmount.gt(subtotal)
  ) {
    throw new Error("INVALID_PURCHASE_DISCOUNT");
  }

  const discountedAmount = subtotal.minus(discountAmount);
  const vatMultiplier = vatRate.div(100).plus(1);

  const netAmount = input.priceIncludesVat
    ? money(discountedAmount.div(vatMultiplier))
    : discountedAmount;

  const vatAmount = input.priceIncludesVat
    ? discountedAmount.minus(netAmount)
    : money(netAmount.mul(vatRate).div(100));

  const lineTotal = netAmount.plus(vatAmount);

  if (lineTotal.gt(MAX_AMOUNT)) {
    throw new Error("PURCHASE_AMOUNT_LIMIT");
  }

  const netUnitCost = netAmount.div(quantity)
    .toDecimalPlaces(6, Decimal.ROUND_HALF_UP);

  return {
    quantity,
    unitCost,
    vatRate,
    priceIncludesVat: input.priceIncludesVat,
    subtotal,
    discountAmount,
    netAmount,
    vatAmount,
    lineTotal,
    netUnitCost,
  };
}

export function calculatePurchaseTotals(
  items: PurchaseLineInput[],
) {
  if (items.length === 0 || items.length > 100) {
    throw new Error("INVALID_PURCHASE_ITEMS");
  }

  const lines = items.map(calculatePurchaseLine);
  const zero = new Decimal(0);

  const netAmount = lines.reduce(
    (sum, line) => sum.plus(line.netAmount), zero,
  );

  const vatAmount = lines.reduce(
    (sum, line) => sum.plus(line.vatAmount), zero,
  );

  const discountAmount = lines.reduce(
    (sum, line) => sum.plus(line.discountAmount), zero,
  );

  const total = netAmount.plus(vatAmount);

  if (
    total.lte(0) ||
    total.gt(MAX_AMOUNT) ||
    discountAmount.gt(MAX_AMOUNT)
  ) {
    throw new Error("INVALID_PURCHASE_TOTAL");
  }

  return {
    lines,
    netAmount,
    vatAmount,
    discountAmount,
    total,
  };
}
