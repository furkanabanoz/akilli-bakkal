import { afterEach, expect, it } from "vitest";
import { assertCampaignOfferMatches, calculateCampaignOffer, signCampaignOffer, verifyCampaignOffer, type CampaignOffer } from "../../src/lib/campaign-offer";

const previous = process.env.AUTH_SECRET;
afterEach(() => { if (previous === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = previous; });

it("binds a signed offer to the store, employee, expiry and unchanged contents", () => {
  process.env.AUTH_SECRET = "test-secret-with-at-least-thirty-two-bytes";
  const offer: CampaignOffer = { storeId: "store-a", userId: "user-a", expiresAt: 2000, discountInput: "0",
    lines: [{ productId: "p", categoryId: null, unit: "PIECE", unitPrice: "10", quantity: "2" }], rules: [] };
  const token = signCampaignOffer(offer);
  expect(verifyCampaignOffer(token, "store-a", "user-a", 1999)).toEqual(offer);
  expect(calculateCampaignOffer(offer, new Date(0)).total).toBe("20.00");
  expect(() => calculateCampaignOffer({ ...offer, lines: [{ ...offer.lines[0], quantity: "1.5" }] }, new Date(0))).toThrow("INVALID_UNIT_QUANTITY");
  expect(calculateCampaignOffer({ ...offer, lines: [{ ...offer.lines[0], unit: "KG", quantity: "1.5" }] }, new Date(0)).total).toBe("15.00");
  expect(() => verifyCampaignOffer(token, "store-b", "user-a", 1000)).toThrow();
  expect(() => verifyCampaignOffer(token, "store-a", "user-b", 1000)).toThrow();
  expect(() => verifyCampaignOffer(token, "store-a", "user-a", 2000)).toThrow();
  const [body, signature] = token.split(".");
  const changed = Buffer.from(JSON.stringify({ ...offer, discountInput: "10" })).toString("base64url");
  expect(() => verifyCampaignOffer(`${changed}.${signature}`, "store-a", "user-a", 1000)).toThrow();
  expect(() => verifyCampaignOffer(`${body}.${signature}!`, "store-a", "user-a", 1000)).toThrow();
});

it("refuses to sign with an inadequate secret", () => {
  process.env.AUTH_SECRET = "weak";
  expect(() => signCampaignOffer({ storeId: "s", userId: "u", expiresAt: 1, lines: [], rules: [], discountInput: "0" })).toThrow("CAMPAIGN_SIGNING_UNAVAILABLE");
});

it("does not issue oversized offers that cannot be verified", () => {
  process.env.AUTH_SECRET = "test-secret-with-at-least-thirty-two-bytes";
  expect(() => signCampaignOffer({ storeId: "s".repeat(100_000), userId: "u", expiresAt: 1,
    lines: [], rules: [], discountInput: "0" })).toThrow("CAMPAIGN_OFFER_INVALID");
});

it("rejects changes to the cart, current price, category, discount or campaign rules", () => {
  const line = { productId: "p", categoryId: "c", unit: "PIECE", unitPrice: "10.00", quantity: "2" };
  const rule = { id: "r", productId: "p", categoryId: null, startsAt: "2026-01-01T00:00:00.000Z",
    endsAt: "2027-01-01T00:00:00.000Z", priority: 1, minimumQuantity: "1", maximumDiscount: null,
    kind: "PERCENT" as const, value: "10" };
  const offer: CampaignOffer = { storeId: "s", userId: "u", expiresAt: 1, lines: [line], rules: [rule], discountInput: "0" };
  expect(() => assertCampaignOfferMatches(offer, { lines: [{ ...line, unitPrice: "10", quantity: "2.000" }], rules: [rule], discountInput: "0.00" })).not.toThrow();
  for (const changed of [{ ...line, quantity: "3" }, { ...line, unitPrice: "10.001" }, { ...line, categoryId: "other" }]) {
    expect(() => assertCampaignOfferMatches(offer, { lines: [changed], rules: [rule], discountInput: "0" })).toThrow("CAMPAIGN_OFFER_CHANGED");
  }
  expect(() => assertCampaignOfferMatches(offer, { lines: [line], rules: [{ ...rule, value: "20" }], discountInput: "0" })).toThrow();
  expect(() => assertCampaignOfferMatches(offer, { lines: [line], rules: [], discountInput: "0" })).toThrow();
  expect(() => assertCampaignOfferMatches(offer, { lines: [line], rules: [rule], discountInput: "1" })).toThrow();
  expect(() => assertCampaignOfferMatches(offer, { lines: [line, line], rules: [rule], discountInput: "0" })).toThrow();
  expect(() => assertCampaignOfferMatches(offer, { lines: [line], rules: [rule, rule], discountInput: "0" })).toThrow();
  expect(() => assertCampaignOfferMatches(offer, { lines: [line], rules: [rule], discountInput: "NaN" })).toThrow();
});
