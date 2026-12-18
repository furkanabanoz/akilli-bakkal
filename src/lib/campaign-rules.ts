import Decimal from "decimal.js";

export type CampaignRule = {
  id: string;
  productId: string | null;
  categoryId: string | null;
  startsAt: string;
  endsAt: string;
  priority: number;
  minimumQuantity: string;
  maximumDiscount: string | null;
  kind: "PERCENT" | "FIXED" | "BUY_THREE_PAY_TWO" | "SECOND_ITEM_PERCENT";
  value: string;
};

type CampaignLine = {
  productId: string;
  categoryId: string | null;
  unit: string;
  unitPrice: string;
  quantity: string;
};

export function resolveCampaigns(lines: CampaignLine[], rules: CampaignRule[], at: Date) {
  const timestamp = at.getTime();
  if (!Number.isFinite(timestamp)) throw new Error("INVALID_CAMPAIGN_TIME");
  for (const rule of rules) {
    const minimum = new Decimal(rule.minimumQuantity);
    const value = new Decimal(rule.value);
    const maximum = rule.maximumDiscount === null ? null : new Decimal(rule.maximumDiscount);
    const start = Date.parse(rule.startsAt), end = Date.parse(rule.endsAt);
    if (Boolean(rule.productId) === Boolean(rule.categoryId) || !Number.isFinite(start) ||
      !Number.isFinite(end) || start >= end || !Number.isInteger(rule.priority) ||
      !minimum.isFinite() || minimum.lte(0) || minimum.decimalPlaces() > 3 ||
      !value.isFinite() || value.lt(0) || value.decimalPlaces() > 2 ||
      (maximum !== null && (!maximum.isFinite() || maximum.lte(0) || maximum.decimalPlaces() > 2)) ||
      !["PERCENT", "FIXED", "BUY_THREE_PAY_TWO", "SECOND_ITEM_PERCENT"].includes(rule.kind) ||
      (["PERCENT", "SECOND_ITEM_PERCENT"].includes(rule.kind) && value.gt(100))) {
      throw new Error("INVALID_CAMPAIGN_RULE");
    }
  }
  const ordered = rules.filter(rule => Date.parse(rule.startsAt) <= timestamp && timestamp < Date.parse(rule.endsAt))
    .sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const result = new Map<string, { campaignId: string; discount: string }>();
  const remaining = new Map<string, Decimal>();
  for (const line of [...lines].sort((a, b) => a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0)) {
    const quantity = new Decimal(line.quantity);
    const price = new Decimal(line.unitPrice);
    const gross = price.mul(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    for (const rule of ordered) {
      if (rule.productId ? rule.productId !== line.productId : !rule.categoryId || rule.categoryId !== line.categoryId) continue;
      if (quantity.lt(rule.minimumQuantity)) continue;
      let raw: Decimal;
      if (rule.kind === "PERCENT") raw = gross.mul(rule.value).div(100);
      else if (rule.kind === "FIXED") raw = new Decimal(rule.value);
      else {
        if (line.unit !== "PIECE" || !quantity.isInteger()) continue;
        raw = rule.kind === "BUY_THREE_PAY_TWO"
          ? quantity.div(3).floor().mul(price)
          : quantity.div(2).floor().mul(price).mul(rule.value).div(100);
      }
      const cap = remaining.get(rule.id) ?? new Decimal(rule.maximumDiscount ?? gross);
      const discount = Decimal.min(raw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP), cap, gross);
      if (discount.lte(0)) continue;
      if (rule.maximumDiscount !== null) remaining.set(rule.id, cap.minus(discount));
      result.set(line.productId, { campaignId: rule.id, discount: discount.toFixed(2) });
      break;
    }
  }
  return result;
}
