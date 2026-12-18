import Decimal from "decimal.js";

function parse(value: string) {
  const normalized = value.trim().replace(",", ".");
  return /^\d{1,10}(?:\.\d{1,6})?$/.test(normalized) ? new Decimal(normalized) : null;
}

export function pricingPreview(costInput: string, grossInput: string, vatInput: string, discountInput = "0") {
  const cost = parse(costInput);
  const gross = parse(grossInput);
  const vat = parse(vatInput);
  const discount = parse(discountInput);
  if (!gross?.gt(0) || !vat || vat.gt(100) || !discount || discount.gte(gross)) return null;
  const net = gross.minus(discount).div(vat.div(100).plus(1));
  const profit = cost?.gt(0) ? net.minus(cost) : null;
  return { net, profit, margin: profit?.div(net).mul(100) ?? null, markup: profit?.div(cost!).mul(100) ?? null };
}

export function recommendedGrossPrice(costInput: string, vatInput: string, targetInput: string, mode: "markup" | "margin") {
  const cost = parse(costInput);
  const vat = parse(vatInput);
  const target = parse(targetInput);
  if (!cost?.gt(0) || !vat || vat.gt(100) || !target || (mode === "margin" && target.gte(100))) return null;
  const fraction = target.div(100);
  const net = mode === "markup" ? cost.mul(fraction.plus(1)) : cost.div(new Decimal(1).minus(fraction));
  const price = net.mul(vat.div(100).plus(1)).toDecimalPlaces(2, Decimal.ROUND_UP);
  return price.lte("9999999999.99") ? price.toFixed(2) : null;
}
