import { expect, it } from "vitest";
import { resolveCampaigns, type CampaignRule } from "../../src/lib/campaign-rules";

it("resolves priority without stacking and applies a shared campaign cap deterministically", () => {
  const rule: CampaignRule = { id: "a", productId: null, categoryId: "food", startsAt: "2026-12-01T00:00:00Z",
    endsAt: "2027-01-01T00:00:00Z", priority: 2, minimumQuantity: "2", maximumDiscount: "9", kind: "SECOND_ITEM_PERCENT", value: "50" };
  const line = { categoryId: "food", unit: "PIECE", unitPrice: "10", quantity: "3" };
  const lines = [{ ...line, productId: "b" }, { ...line, productId: "a" }];
  const date = new Date("2026-12-18T00:00:00Z");
  expect([...resolveCampaigns(lines, [{ ...rule, id: "b", priority: 1, kind: "BUY_THREE_PAY_TWO" }, rule], date)])
    .toEqual([["a", { campaignId: "a", discount: "5.00" }], ["b", { campaignId: "a", discount: "4.00" }]]);
  expect(resolveCampaigns(lines, [rule], new Date(rule.endsAt)).size).toBe(0);
  expect(resolveCampaigns([{ ...lines[0], unit: "KG" }], [rule], date).size).toBe(0);
});

it("rejects malformed or ambiguous rules rather than applying a financial discount", () => {
  const rule: CampaignRule = { id: "a", productId: "p", categoryId: null,
    startsAt: "2026-01-01T00:00:00Z", endsAt: "2027-01-01T00:00:00Z", priority: 1,
    minimumQuantity: "1", maximumDiscount: null, kind: "PERCENT", value: "10" };
  const at = new Date("2026-12-18T00:00:00Z");
  for (const invalid of [
    { ...rule, categoryId: "c" }, { ...rule, productId: null },
    { ...rule, value: "101" }, { ...rule, value: "NaN" },
    { ...rule, minimumQuantity: "0" }, { ...rule, maximumDiscount: "-1" },
    { ...rule, kind: "UNKNOWN" as CampaignRule["kind"] }, { ...rule, endsAt: rule.startsAt },
  ]) expect(() => resolveCampaigns([], [invalid], at)).toThrow("INVALID_CAMPAIGN_RULE");
});
