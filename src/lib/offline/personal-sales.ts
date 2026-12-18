import Decimal from "decimal.js";
import { getOfflineDb } from "./db";
import { calculateSalePayment, calculateSaleTotals } from "../sale-calculator";
import { sealPersonalSale, verifyGrant, type PersonalProfile, type PersonalVault } from "./personal-profile";
import type { ScopedOfflineSaleRequest } from "./sale-types";
import { decodeBytes, encodeBytes } from "./authorization-types";

export async function recordPersonalSale(
  profile: PersonalProfile, vault: PersonalVault, signingKey: CryptoKey,
  activeToken: string, request: ScopedOfflineSaleRequest,
) {
  const authorization = await verifyGrant(profile);
  if (!["CASH", "CREDIT"].includes(request.payload.paymentMethod) ||
    request.payload.paymentSplitsInput !== undefined || !vault.catalog.cashSession ||
    request.cashSessionId !== vault.catalog.cashSession.id) throw new Error("OFFLINE_INVALID_SALE");
  const products = new Map(vault.catalog.products.map((product) => [product.id, product]));
  const items = request.payload.items;
  if (new Set(items.map((item) => item.productId)).size !== items.length) {
    throw new Error("OFFLINE_DUPLICATE_PRODUCT");
  }
  const totals = calculateSaleTotals(items.map((item) => {
    const product = products.get(item.productId);
    if (!product || !Number.isFinite(item.quantity) || item.quantity <= 0 ||
      (product.unit === "PIECE" && !Number.isInteger(item.quantity))) throw new Error("OFFLINE_INVALID_PRODUCT");
    return { productId: product.id, quantity: item.quantity, unitPrice: product.salePrice };
  }), request.payload.discountInput);
  calculateSalePayment(totals.total, request.payload.paymentMethod, request.payload.cashReceivedInput);
  if (request.payload.paymentMethod === "CREDIT" &&
    !vault.catalog.customers.some((customer) => customer.id === request.payload.customerId)) {
    throw new Error("OFFLINE_CUSTOMER_REQUIRED");
  }
  if (JSON.stringify(request.payload.financialSnapshot) !== JSON.stringify({
    products: items.map((item) => {
      const product = products.get(item.productId)!;
      return { productId: product.id, unitPrice: product.salePrice, vatRate: product.vatRate };
    }),
    subtotal: totals.subtotal, discountTotal: totals.discountTotal, total: totals.total,
  })) throw new Error("OFFLINE_FINANCIAL_CONFLICT");
  const sealed = await sealPersonalSale(profile, signingKey, request);
  const requestFingerprint = encodeBytes(await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(JSON.stringify(request))));
  if (!vault.historyKey) throw new Error("OFFLINE_PROFILE_UNAVAILABLE");
  const historyKey = await crypto.subtle.importKey("raw", decodeBytes(vault.historyKey), "AES-GCM", false, ["encrypt"]);
  const historyIv = crypto.getRandomValues(new Uint8Array(12));
  const history = {
    createdAt: new Date().toISOString(),
    items: items.map((item) => ({ ...item, name: products.get(item.productId)!.name })),
    total: totals.total,
  };
  const historyCiphertext = await crypto.subtle.encrypt({
    name: "AES-GCM", iv: historyIv, additionalData: new TextEncoder().encode(request.idempotencyKey),
  }, historyKey, new TextEncoder().encode(JSON.stringify(history)));
  const db = getOfflineDb();
  return db.transaction("rw", [db.personalProfiles, db.deviceActiveUsers, db.sealedOperations,
    db.personalReservations, db.onlineCheckouts], async () => {
    const fresh = await db.personalProfiles.get(profile.id);
    const active = await db.deviceActiveUsers.get(profile.deviceId);
    if (!fresh || fresh.revoked || fresh.grant !== profile.grant ||
      active?.token !== activeToken || active.profileId !== profile.id) {
      throw new Error("OFFLINE_PROFILE_LOCKED");
    }
    // Cryptographic verification was done before entering the IndexedDB transaction.
    if (authorization.expiresAt <= Date.now() || Date.now() + 60_000 < fresh.lastObservedAt) {
      throw new Error("OFFLINE_AUTHORIZATION_EXPIRED");
    }
    const previous = await db.sealedOperations.get(request.idempotencyKey);
    if (previous) {
      if (previous.profileId !== profile.id || previous.requestFingerprint !== requestFingerprint) {
        throw new Error("OFFLINE_OPERATION_ID_CONFLICT");
      }
      return previous;
    }
    if (await db.onlineCheckouts.get([profile.storeId, profile.userId])) {
      throw new Error("UNCONFIRMED_ONLINE_SALE");
    }
    for (const item of items) {
      const id = JSON.stringify([profile.storeId, profile.deviceId, item.productId]);
      const reserved = await db.personalReservations.get(id);
      const quantity = new Decimal(reserved?.quantity ?? "0").add(item.quantity);
      if (quantity.gt(products.get(item.productId)!.quantity)) throw new Error("OFFLINE_INSUFFICIENT_STOCK");
      await db.personalReservations.put({ id, deviceId: profile.deviceId,
        storeId: profile.storeId, productId: item.productId, quantity: quantity.toString() });
    }
    await db.personalProfiles.update(profile.id, { lastObservedAt: Date.now() });
    const operation = { id: request.idempotencyKey, deviceId: profile.deviceId,
      profileId: profile.id, sealed, status: "PENDING" as const, attempts: 0, leaseUntil: 0, saleId: null,
      requestFingerprint,
      personalHistory: { iv: encodeBytes(historyIv), ciphertext: encodeBytes(historyCiphertext) } };
    await db.sealedOperations.add(operation);
    return operation;
  });
}

export { verifyGrant };
