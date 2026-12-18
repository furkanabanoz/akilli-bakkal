import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import Decimal from "decimal.js";
import { calculateSaleTotals } from "./sale-calculator";
import { resolveCampaigns, type CampaignRule } from "./campaign-rules";

type Line = { productId: string; categoryId: string | null; unit: string; unitPrice: string; quantity: string };
export type CampaignOffer = { storeId: string; userId: string; expiresAt: number; lines: Line[]; rules: CampaignRule[]; discountInput: string };

function secret() {
  const value = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!value || Buffer.byteLength(value) < 32) throw new Error("CAMPAIGN_SIGNING_UNAVAILABLE");
  return value;
}

export function calculateCampaignOffer(offer: CampaignOffer, at: Date) {
  for (const line of offer.lines) {
    const quantity = new Decimal(line.quantity);
    if (line.unit === "PIECE" && !quantity.isInteger()) throw new Error("INVALID_UNIT_QUANTITY");
  }
  const applied = resolveCampaigns(offer.lines, offer.rules, at);
  const totals = calculateSaleTotals(offer.lines.map(line => ({
    ...line, campaignDiscount: applied.get(line.productId)?.discount,
  })), offer.discountInput);
  return { ...totals, applied: [...applied].map(([productId, item]) => ({ productId, ...item })) };
}

export function signCampaignOffer(offer: CampaignOffer) {
  const body = Buffer.from(JSON.stringify(offer)).toString("base64url");
  const signature = createHmac("sha256", secret()).update(body).digest("base64url");
  const token = `${body}.${signature}`;
  if (token.length > 100_000) throw new Error("CAMPAIGN_OFFER_INVALID");
  return token;
}

export function verifyCampaignOffer(token: string, storeId: string, userId: string, now = Date.now()) {
  if (token.length > 100_000) throw new Error("CAMPAIGN_OFFER_INVALID");
  const parts = token.split(".");
  if (parts.length !== 2 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) throw new Error("CAMPAIGN_OFFER_INVALID");
  const expected = createHmac("sha256", secret()).update(parts[0]).digest();
  const actual = Buffer.from(parts[1], "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error("CAMPAIGN_OFFER_INVALID");
  let offer: CampaignOffer;
  try { offer = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as CampaignOffer; }
  catch { throw new Error("CAMPAIGN_OFFER_INVALID"); }
  if (!offer || typeof offer !== "object") throw new Error("CAMPAIGN_OFFER_INVALID");
  if (offer.storeId !== storeId || offer.userId !== userId || !Number.isSafeInteger(offer.expiresAt) ||
      offer.expiresAt <= now || !Array.isArray(offer.lines) || !Array.isArray(offer.rules)) throw new Error("CAMPAIGN_OFFER_EXPIRED");
  return offer;
}

export function campaignRequestHash(lines: Line[], discount: string) {
  return createHash("sha256").update(JSON.stringify({ lines: [...lines].sort((a, b) => a.productId.localeCompare(b.productId)), discount })).digest("hex");
}

/** Compare the signed quote against values re-read in the sale transaction. */
export function assertCampaignOfferMatches(offer: CampaignOffer, current: Pick<CampaignOffer, "lines" | "rules" | "discountInput">) {
  for (const snapshot of [offer, current]) {
    if (snapshot.lines.length === 0 || snapshot.lines.length > 100 ||
        new Set(snapshot.lines.map(line => line.productId)).size !== snapshot.lines.length ||
        new Set(snapshot.rules.map(rule => rule.id)).size !== snapshot.rules.length ||
        !new Decimal(snapshot.discountInput).isFinite()) {
      throw new Error("CAMPAIGN_OFFER_CHANGED");
    }
  }
  const normalizeLines = (lines: Line[]) => lines.map(line => ({
    productId: line.productId, categoryId: line.categoryId, unit: line.unit,
    unitPrice: new Decimal(line.unitPrice).toString(), quantity: new Decimal(line.quantity).toString(),
  })).sort((a, b) => a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0);
  const normalizeRules = (rules: CampaignRule[]) => rules.map(rule => ({
    id: rule.id, productId: rule.productId, categoryId: rule.categoryId, startsAt: rule.startsAt,
    endsAt: rule.endsAt, priority: rule.priority, minimumQuantity: new Decimal(rule.minimumQuantity).toString(),
    maximumDiscount: rule.maximumDiscount === null ? null : new Decimal(rule.maximumDiscount).toString(),
    kind: rule.kind, value: new Decimal(rule.value).toString(),
  })).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (JSON.stringify(normalizeLines(offer.lines)) !== JSON.stringify(normalizeLines(current.lines)) ||
      JSON.stringify(normalizeRules(offer.rules)) !== JSON.stringify(normalizeRules(current.rules)) ||
      !new Decimal(offer.discountInput).equals(current.discountInput)) {
    throw new Error("CAMPAIGN_OFFER_CHANGED");
  }
}
