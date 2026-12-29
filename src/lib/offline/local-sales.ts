import {
  calculateSaleTotals,
  calculateSalePayment,
} from "../sale-calculator";
import Decimal from "decimal.js";
import { getOfflineDb } from "./db";
import { getScopeKey } from "./scope";
import { enqueueOfflineSale } from "./queue";
import { getAvailableOfflineStock } from "./local-stock";
import type { OfflineScope } from "./types";
import type { OfflineSalePayload } from "./sale-types";
import { offlineCommercialWindowAllowsSale } from "./commercial-window";


function serializeForComparison(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(serializeForComparison).join(",")}]`;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b));

    return `{${entries.map(([key, item]) =>
      `${JSON.stringify(key)}:${serializeForComparison(item)}`
    ).join(",")}}`;
  }

  return JSON.stringify(value) ?? "undefined";
}

export async function recordLocalSale(
  scope: OfflineScope,
  payload: OfflineSalePayload,
  cashSessionId: string,
  operationId?: string,
) {
  const db = getOfflineDb();

  return db.transaction(
    "rw",
    db.products,
    db.operations,
    db.cashSessions,
    db.customers,
    db.onlineCheckouts,
    async () => {
      // Offline satış yalnızca nakit ve veresiye kabul eder.
      if (
        !["CASH", "CREDIT"].includes(payload.paymentMethod) ||
        payload.paymentSplitsInput !== undefined
      ) {
        throw new Error("OFFLINE_PAYMENT_METHOD_NOT_ALLOWED");
      }

      // Daha önce kaydedilmiş aynı satış varsa stok kontrolünden önce döndür.
      if (operationId !== undefined) {
        const existing = await db.operations.get(operationId);

        if (existing) {
          const sameOperation =
            existing.storeId === scope.storeId &&
            existing.userId === scope.userId &&
            existing.deviceId === scope.deviceId &&
            existing.type === "SALE" &&
            existing.schemaVersion === 1 &&
            existing.cashSessionId === cashSessionId &&
            existing.dependsOn.length === 0 &&
            serializeForComparison(existing.payload) ===
              serializeForComparison(payload);

          if (!sameOperation) {
            throw new Error("OFFLINE_OPERATION_ID_CONFLICT");
          }

          return existing;
        }
      }

      if (await db.onlineCheckouts.get([scope.storeId, scope.userId])) {
        throw new Error("UNCONFIRMED_ONLINE_SALE");
      }

      const session = await db.cashSessions.get([
        ...getScopeKey(scope),
        cashSessionId,
      ]);

      if (!session) {
        throw new Error("OFFLINE_CASH_SESSION_REQUIRED");
      }
      if (!offlineCommercialWindowAllowsSale(session)) {
        throw new Error("Aboneliğin çevrimdışı satış süresi doldu veya cihaz saati değişti. Bağlantı kurup aboneliği doğrulayın. Kayıtlı sepet ve satışlar korunuyor.");
      }

      if (
        !Array.isArray(payload.items) ||
        payload.items.length === 0 ||
        payload.items.length > 100
      ) {
        throw new Error("INVALID_OFFLINE_SALE_ITEMS");
      }

      const quantities = new Map<string, Decimal>();

      for (const item of payload.items) {
        if (
          typeof item.productId !== "string" ||
          !Number.isFinite(item.quantity) ||
          item.quantity <= 0 ||
          item.quantity > 10000
        ) {
          throw new Error("INVALID_OFFLINE_QUANTITY");
        }

        const quantity = new Decimal(item.quantity);

        if (quantity.decimalPlaces() > 3) {
          throw new Error("INVALID_OFFLINE_QUANTITY");
        }

        quantities.set(
          item.productId,
          (quantities.get(item.productId) ?? new Decimal(0))
            .add(quantity),
        );
      }

      const financialItems: {
        productId: string;
        unitPrice: string;
        quantity: string;
      }[] = [];

      const snapshot = payload.financialSnapshot;

      if (
        !snapshot ||
        !Array.isArray(snapshot.products) ||
        snapshot.products.length !== quantities.size
      ) {
        throw new Error("OFFLINE_FINANCIAL_CONFLICT");
      }
      if (snapshot.campaign && snapshot.campaign.expiresAt <= Date.now()) {
        throw new Error("OFFLINE_FINANCIAL_CONFLICT");
      }

      for (const [productId, quantity] of quantities) {
        const product = await db.products.get([
          ...getScopeKey(scope),
          productId,
        ]);

        if (!product || !product.active) {
          throw new Error("OFFLINE_PRODUCT_NOT_FOUND");
        }

        if (
          quantity.gt(10000) ||
          (product.unit === "PIECE" && !quantity.isInteger())
        ) {
          throw new Error("INVALID_OFFLINE_QUANTITY");
        }

        const price = snapshot.products.find(
          item => item.productId === productId,
        );

        if (
          !price ||
          !new Decimal(price.unitPrice).eq(product.salePrice) ||
          !new Decimal(price.vatRate).eq(product.vatRate)
        ) {
          throw new Error("OFFLINE_FINANCIAL_CONFLICT");
        }

        financialItems.push({
          productId,
          unitPrice: product.salePrice,
          quantity: quantity.toString(),
        });

        const available = await getAvailableOfflineStock(
          scope,
          productId,
        );

        if (quantity.gt(available)) {
          throw new Error("OFFLINE_INSUFFICIENT_STOCK");
        }
      }

      const totals = calculateSaleTotals(
        financialItems.map(item => ({
          ...item,
          campaignDiscount: snapshot.campaign?.discounts.find(discount => discount.productId === item.productId)?.discount,
        })),
        payload.discountInput,
      );

      if (
        !new Decimal(totals.subtotal).eq(snapshot.subtotal) ||
        !new Decimal(totals.discountTotal).eq(snapshot.discountTotal) ||
        !new Decimal(totals.total).eq(snapshot.total)
      ) {
        throw new Error("OFFLINE_FINANCIAL_CONFLICT");
      }

      const payment = calculateSalePayment(
        totals.total,
        payload.paymentMethod,
        payload.cashReceivedInput,
        payload.paymentSplitsInput,
      );

      if (new Decimal(payment.creditAmount).gt(0)) {
        const customer = payload.customerId
          ? await db.customers.get([
              ...getScopeKey(scope),
              payload.customerId,
            ])
          : null;

        if (!customer) {
          throw new Error("OFFLINE_CUSTOMER_REQUIRED");
        }
      } else if (payload.customerId !== undefined) {
        throw new Error("INVALID_OFFLINE_CUSTOMER");
      }

      return enqueueOfflineSale(
        scope,
        payload,
        cashSessionId,
        operationId,
      );
    },
  );
}
