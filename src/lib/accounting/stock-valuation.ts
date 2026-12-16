import { Prisma } from "@/generated/prisma/client";

type Decimal = Prisma.Decimal;

const MAX_QUANTITY = new Prisma.Decimal("999999999.999");
const MAX_STOCK_VALUE = new Prisma.Decimal("999999999999999999.99");
const MAX_UNIT_COST = new Prisma.Decimal("99999999999999.999999");


type StockPurchaseInput = {
  currentQuantity: Decimal;
  currentValue: Decimal | null;
  purchaseQuantity: Decimal;
  purchaseNetAmount: Decimal;
};

export function calculateStockPurchase(
  input: StockPurchaseInput,
) {
  const {
    currentQuantity,
    currentValue,
    purchaseQuantity,
    purchaseNetAmount,
  } = input;

  if (
    !currentQuantity.isFinite() ||
    !purchaseQuantity.isFinite() ||
    !purchaseNetAmount.isFinite() ||
    currentQuantity.lt(0) ||
    purchaseQuantity.lte(0) ||
    purchaseNetAmount.lt(0)
  ) {
    throw new Error("INVALID_STOCK_VALUATION");
  }

  if (
    currentValue !== null &&
    (!currentValue.isFinite() || currentValue.lt(0))
  ) {
    throw new Error("INVALID_STOCK_VALUE");
  }

  if (currentQuantity.gt(0) && currentValue === null) {
    throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
  }

  if (
    currentQuantity.isZero() &&
    currentValue !== null &&
    !currentValue.isZero()
  ) {
    throw new Error("STOCK_VALUE_MISMATCH");
  }

  const valueBefore = currentValue ?? new Prisma.Decimal(0);

  const quantityAfter = currentQuantity.plus(
    purchaseQuantity,
  );

  const valueChange = purchaseNetAmount.toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP,
  );

  const valueAfter = valueBefore.plus(valueChange);

  if (
    currentQuantity.decimalPlaces() > 3 ||
    purchaseQuantity.decimalPlaces() > 3 ||
    quantityAfter.gt(MAX_QUANTITY)
  ) {
    throw new Error("STOCK_LIMIT_EXCEEDED");
  }

  if (valueAfter.gt(MAX_STOCK_VALUE)) {
    throw new Error("STOCK_VALUE_LIMIT_EXCEEDED");
  }


  const averageCost = valueAfter.div(quantityAfter)
    .toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);

  const unitCost = valueChange.div(purchaseQuantity)
    .toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);

  if (
    averageCost.gt(MAX_UNIT_COST) ||
    unitCost.gt(MAX_UNIT_COST)
  ) {
    throw new Error("STOCK_COST_LIMIT_EXCEEDED");
  }


  return {
    quantityBefore: currentQuantity,
    quantityAfter,
    valueBefore,
    valueChange,
    valueAfter,
    averageCost,
    unitCost,
  };
}

type StockSaleInput = {
  currentQuantity: Decimal;
  currentValue: Decimal | null;
  saleQuantity: Decimal;
};

export function calculateStockSale(
  input: StockSaleInput,
) {
  const {
    currentQuantity,
    currentValue,
    saleQuantity,
  } = input;

  if (
    !currentQuantity.isFinite() ||
    !saleQuantity.isFinite() ||
    currentQuantity.lt(0) ||
    saleQuantity.lte(0) ||
    saleQuantity.gt(currentQuantity)
  ) {
    throw new Error("INVALID_STOCK_SALE");
  }

  if (currentValue === null) {
    throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
  }

  if (!currentValue.isFinite() || currentValue.lt(0)) {
    throw new Error("INVALID_STOCK_VALUE");
  }

  const unitCost = currentValue.div(currentQuantity)
    .toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);

  const quantityAfter = currentQuantity.minus(saleQuantity);

  const costAmount = quantityAfter.isZero()
    ? currentValue
    : currentValue.mul(saleQuantity).div(currentQuantity)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const valueAfter = currentValue.minus(costAmount);

  const averageCost = quantityAfter.isZero()
    ? new Prisma.Decimal(0)
    : valueAfter.div(quantityAfter)
        .toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);

  return {
    quantityBefore: currentQuantity,
    quantityAfter,
    valueBefore: currentValue,
    valueChange: costAmount.negated(),
    valueAfter,
    unitCost,
    costAmount,
    averageCost,
  };
}

type StockReturnInput = {
  currentQuantity: Decimal;
  currentValue: Decimal | null;
  returnQuantity: Decimal;
  returnCostAmount: Decimal;
};

export function calculateStockReturn(
  input: StockReturnInput,
) {
  return calculateStockPurchase({
    currentQuantity: input.currentQuantity,
    currentValue: input.currentValue,
    purchaseQuantity: input.returnQuantity,
    purchaseNetAmount: input.returnCostAmount,
  });
}

type OpeningStockInput = {
  quantity: Decimal;
  unitCost: Decimal;
};

export function calculateOpeningStock(
  input: OpeningStockInput,
) {
  const { quantity, unitCost } = input;

  if (
    !quantity.isFinite() ||
    !unitCost.isFinite() ||
    quantity.lt(0) ||
    unitCost.lt(0) ||
    quantity.decimalPlaces() > 3 ||
    unitCost.decimalPlaces() > 6 ||
    quantity.gt("999999999.999") ||
    unitCost.gt("99999999999999.999999")
  ) {
    throw new Error("INVALID_OPENING_STOCK");
  }

  const inventoryValue = quantity.mul(unitCost)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  if (inventoryValue.gt("999999999999999999.99")) {
    throw new Error("STOCK_VALUE_LIMIT_EXCEEDED");
  }

  const averageCost = quantity.isZero()
    ? new Prisma.Decimal(0)
    : inventoryValue.div(quantity)
        .toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);

  if (averageCost.gt(MAX_UNIT_COST)) {
    throw new Error("STOCK_COST_LIMIT_EXCEEDED");
  }

  return {
    quantity,
    unitCost,
    inventoryValue,
    averageCost,
  };
}

type ReturnCostInput = {
  soldQuantity: Decimal;
  originalCostAmount: Decimal;
  previouslyReturnedQuantity: Decimal;
  returnQuantity: Decimal;
};

export function calculateReturnCost(
  input: ReturnCostInput,
) {
  const {
    soldQuantity,
    originalCostAmount,
    previouslyReturnedQuantity,
    returnQuantity,
  } = input;

  if (
    !soldQuantity.isFinite() ||
    !originalCostAmount.isFinite() ||
    !previouslyReturnedQuantity.isFinite() ||
    !returnQuantity.isFinite() ||
    soldQuantity.lte(0) ||
    originalCostAmount.lt(0) ||
    originalCostAmount.decimalPlaces() > 2 ||
    previouslyReturnedQuantity.lt(0) ||
    returnQuantity.lte(0)
  ) {
    throw new Error("INVALID_RETURN_COST");
  }

  const cumulativeQuantity =
    previouslyReturnedQuantity.plus(returnQuantity);

  if (cumulativeQuantity.gt(soldQuantity)) {
    throw new Error("RETURN_QUANTITY_EXCEEDED");
  }

  const previousCost = originalCostAmount
    .mul(previouslyReturnedQuantity)
    .div(soldQuantity)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const cumulativeCost = cumulativeQuantity.eq(soldQuantity)
    ? originalCostAmount
    : originalCostAmount
        .mul(cumulativeQuantity)
        .div(soldQuantity)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  return cumulativeCost.minus(previousCost);
}

type StockCountInput = {
  currentQuantity: Decimal;
  currentValue: Decimal;
  countedQuantity: Decimal;
  confirmedUnitCost?: Decimal;
};

export function calculateStockCount(
  input: StockCountInput,
) {
  const {
    currentQuantity,
    currentValue,
    countedQuantity,
    confirmedUnitCost,
  } = input;

  if (
    !currentQuantity.isFinite() ||
    !currentValue.isFinite() ||
    !countedQuantity.isFinite() ||
    currentQuantity.lt(0) ||
    currentValue.lt(0) ||
    countedQuantity.lt(0) ||
    currentQuantity.gt(MAX_QUANTITY) ||
    countedQuantity.gt(MAX_QUANTITY) ||
    currentQuantity.decimalPlaces() > 3 ||
    countedQuantity.decimalPlaces() > 3 ||
    currentValue.decimalPlaces() > 2 ||
    currentValue.gt(MAX_STOCK_VALUE)
  ) {
    throw new Error("INVALID_STOCK_COUNT");
  }

  if (currentQuantity.isZero() && !currentValue.isZero()) {
    throw new Error("STOCK_VALUE_MISMATCH");
  }

  const difference = countedQuantity.minus(currentQuantity);

  if (difference.isZero()) {
    const zero = new Prisma.Decimal(0);

    const averageCost = currentQuantity.isZero()
      ? zero
      : currentValue.div(currentQuantity)
          .toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);

    if (averageCost.gt(MAX_UNIT_COST)) {
      throw new Error("STOCK_COST_LIMIT_EXCEEDED");
    }

    return {
      quantityBefore: currentQuantity,
      quantityAfter: countedQuantity,
      valueBefore: currentValue,
      valueChange: zero,
      valueAfter: currentValue,
      averageCost,
      unitCost: averageCost,
    };
  }

  if (difference.lt(0)) {
    const result = calculateStockSale({
      currentQuantity,
      currentValue,
      saleQuantity: difference.abs(),
    });

    if (
      result.averageCost.gt(MAX_UNIT_COST) ||
      result.unitCost.gt(MAX_UNIT_COST)
    ) {
      throw new Error("STOCK_COST_LIMIT_EXCEEDED");
    }

    return result;
  }

  if (
    confirmedUnitCost === undefined ||
    !confirmedUnitCost.isFinite() ||
    confirmedUnitCost.lt(0) ||
    confirmedUnitCost.gt(MAX_UNIT_COST) ||
    confirmedUnitCost.decimalPlaces() > 6
  ) {
    throw new Error("STOCK_COUNT_COST_REQUIRED");
  }

  return calculateStockPurchase({
    currentQuantity,
    currentValue,
    purchaseQuantity: difference,
    purchaseNetAmount: difference.mul(confirmedUnitCost),
  });
}
