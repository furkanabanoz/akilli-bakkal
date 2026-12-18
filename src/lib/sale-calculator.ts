import Decimal from "decimal.js";

const MAX_AMOUNT = new Decimal("9999999999.99");

export function calculateSaleTotals(
  items: {
    productId: string;
    unitPrice: string;
    quantity: string | number;
    campaignDiscount?: string;
  }[],
  discountInput: string,
) {
  const discount = new Decimal(discountInput || "0");

  if (
    !discount.isFinite() ||
    discount.isNegative() ||
    discount.decimalPlaces() > 2
  ) {
    throw new Error("INVALID_DISCOUNT");
  }

  if (!items.length || items.length > 100) {
    throw new Error("INVALID_SALE_ITEMS");
  }

  const lines = [...items]
    .sort((a, b) => a.productId.localeCompare(b.productId))
    .map(item => {
      const price = new Decimal(item.unitPrice);
      const quantity = new Decimal(item.quantity);

      if (
        !price.isFinite() ||
        !quantity.isFinite() ||
        price.lte(0) ||
        quantity.lte(0) ||
        price.decimalPlaces() > 2 ||
        quantity.decimalPlaces() > 3 ||
        quantity.gt(10000)
      ) {
        throw new Error("INVALID_SALE_ITEM");
      }

      const gross = price.mul(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const campaignDiscount = new Decimal(item.campaignDiscount ?? "0");
      if (!campaignDiscount.isFinite() || campaignDiscount.lt(0) ||
        campaignDiscount.decimalPlaces() > 2 || campaignDiscount.gt(gross)) {
        throw new Error("INVALID_CAMPAIGN_DISCOUNT");
      }
      return {
        productId: item.productId,
        gross,
        campaignDiscount,
        afterCampaign: gross.minus(campaignDiscount),
      };
    });

  if (new Set(lines.map(line => line.productId)).size !== lines.length) {
    throw new Error("DUPLICATE_SALE_PRODUCT");
  }

  const subtotal = lines.reduce(
    (sum, line) => sum.add(line.gross),
    new Decimal(0),
  );

  if (subtotal.gt(MAX_AMOUNT)) {
    throw new Error("SALE_TOTAL_TOO_LARGE");
  }

  const campaignTotal = lines.reduce((sum, line) => sum.plus(line.campaignDiscount), new Decimal(0));
  if (discount.gt(subtotal.minus(campaignTotal))) {
    throw new Error("DISCOUNT_EXCEEDS_TOTAL");
  }

  let remainingGross = subtotal.minus(campaignTotal);
  let remainingDiscount = discount;

  const calculatedLines = lines.map((line, index) => {
    const allocated = remainingGross.isZero()
      ? new Decimal(0)
      : index === lines.length - 1
        ? remainingDiscount
        : Decimal.min(
            remainingDiscount.mul(line.afterCampaign)
              .div(remainingGross)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
            line.afterCampaign,
            remainingDiscount,
          );

    remainingGross = remainingGross.sub(line.afterCampaign);
    remainingDiscount = remainingDiscount.sub(allocated);
    const lineDiscount = allocated.plus(line.campaignDiscount);

    return {
      productId: line.productId,
      gross: line.gross.toFixed(2),
      discountAmount: lineDiscount.toFixed(2),
      lineTotal: line.gross.sub(lineDiscount).toFixed(2),
    };
  });

  if (!remainingDiscount.isZero()) {
    throw new Error("DISCOUNT_ALLOCATION_FAILED");
  }

  return {
    subtotal: subtotal.toFixed(2),
    discountTotal: discount.plus(campaignTotal).toFixed(2),
    total: subtotal.sub(discount).sub(campaignTotal).toFixed(2),
    lines: calculatedLines,
  };
}

export type SaleTender = "CASH" | "CARD" | "CREDIT";

export function calculateSalePayment(
  totalInput: string,
  method: SaleTender | "MIXED",
  cashReceivedInput: string,
  splits?: { method: SaleTender; amount: string }[],
) {
  function money(value: string) {
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) {
      throw new Error("INVALID_PAYMENT_AMOUNT");
    }

    const amount = new Decimal(value);

    if (amount.gt(MAX_AMOUNT)) {
      throw new Error("INVALID_PAYMENT_AMOUNT");
    }

    return amount;
  }

  const total = money(totalInput);

  const methods = ["CASH", "CARD", "CREDIT"];

  if (method !== "MIXED" && !methods.includes(method)) {
    throw new Error("INVALID_PAYMENT_METHOD");
  }

  if (method !== "MIXED" && splits !== undefined) {
    throw new Error("INVALID_PAYMENT_SPLITS");
  }

  const allocations = method === "MIXED"
    ? (splits ?? []).map(split => ({
        method: split.method,
        amount: money(split.amount),
      }))
    : [{ method, amount: total }];

  if (
    method === "MIXED" &&
    (
      allocations.length < 2 ||
      allocations.length > 3 ||
      new Set(allocations.map(a => a.method)).size !== allocations.length ||
      allocations.some(a =>
        !methods.includes(a.method) || a.amount.lte(0)
      )
    )
  ) {
    throw new Error("INVALID_PAYMENT_SPLITS");
  }

  const allocatedTotal = allocations.reduce(
    (sum, allocation) => sum.add(allocation.amount),
    new Decimal(0),
  );

  if (!allocatedTotal.eq(total)) {
    throw new Error("PAYMENT_TOTAL_MISMATCH");
  }

  const cashAmount = allocations.find(
    allocation => allocation.method === "CASH",
  )?.amount ?? new Decimal(0);

  const creditAmount = allocations.find(
    allocation => allocation.method === "CREDIT",
  )?.amount ?? new Decimal(0);

  const cashReceived = cashReceivedInput.trim()
    ? money(cashReceivedInput.trim())
    : null;

  if (cashAmount.gt(0) && cashReceived === null) {
    throw new Error("CASH_RECEIVED_REQUIRED");
  }

  if (cashAmount.isZero() && cashReceived !== null &&
      !(method === "CASH" && total.isZero() && cashReceived.isZero())) {
    throw new Error("UNEXPECTED_CASH_RECEIVED");
  }

  if (cashReceived !== null && cashReceived.lt(cashAmount)) {
    throw new Error("INSUFFICIENT_CASH");
  }

  return {
    allocations: allocations.map(allocation => ({
      method: allocation.method,
      amount: allocation.amount.toFixed(2),
    })),
    cashAmount: cashAmount.toFixed(2),
    creditAmount: creditAmount.toFixed(2),
    changeDue: cashReceived
      ? cashReceived.sub(cashAmount).toFixed(2)
      : "0.00",
  };
}
