import Decimal from "decimal.js";
import { getOfflineDb } from "./db";
import { getScopeKey } from "./scope";
import type { OfflineScope } from "./types";
import type { OfflineSalePayload } from "./sale-types";

export async function getAvailableOfflineStock(
  scope: OfflineScope,
  productId: string,
): Promise<string> {
  const db = getOfflineDb();

  return db.transaction(
    "r",
    db.products,
    db.operations,
    async () => {
      const product = await db.products.get([
        ...getScopeKey(scope),
        productId,
      ]);

      if (!product || !product.active) {
        throw new Error("OFFLINE_PRODUCT_NOT_FOUND");
      }

      let available = new Decimal(product.quantity);

      const operations = await db.operations
        .where("[storeId+userId+deviceId]")
        .equals(getScopeKey(scope))
        .toArray();

      for (const operation of operations) {
        if (
          operation.type !== "SALE" ||
          (operation.status === "SYNCED" && operation.catalogReconciledAt)
        ) continue;

        const payload = operation.payload as OfflineSalePayload;

        for (const item of payload.items) {
          if (item.productId === productId) {
            available = available.sub(item.quantity);
          }
        }
      }

      return Decimal.max(0, available).toFixed(3);
    },
  );
}
