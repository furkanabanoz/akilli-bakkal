import { getOfflineDb } from "./db";
import type { OfflineScope } from "./types";
import type {
  OfflineProduct,
  OfflineCategory,
  OfflineCustomer,
  OfflineSupplier,
} from "./catalog-types";

export async function getOfflineProducts(
  scope: OfflineScope,
): Promise<OfflineProduct[]> {
  return getOfflineDb()
    .products
    .where("[storeId+userId+deviceId]")
    .equals([scope.storeId, scope.userId, scope.deviceId])
    .toArray();
}

export async function getOfflineProductByBarcode(
  scope: OfflineScope,
  barcode: string,
): Promise<OfflineProduct | undefined> {
  const normalized = barcode.trim();

  if (!normalized) return undefined;

  const products = await getOfflineProducts(scope);

  return products.find(
    (product) =>
      product.active && product.barcodes.includes(normalized),
  );
}

export async function getOfflineCategories(
  scope: OfflineScope,
): Promise<OfflineCategory[]> {
  return getOfflineDb()
    .categories
    .where("[storeId+userId+deviceId]")
    .equals([scope.storeId, scope.userId, scope.deviceId])
    .toArray();
}

export async function getOfflineCustomers(
  scope: OfflineScope,
): Promise<OfflineCustomer[]> {
  return getOfflineDb()
    .customers
    .where("[storeId+userId+deviceId]")
    .equals([scope.storeId, scope.userId, scope.deviceId])
    .toArray();
}

export async function getOfflineSuppliers(
  scope: OfflineScope,
): Promise<OfflineSupplier[]> {
  return getOfflineDb()
    .suppliers
    .where("[storeId+userId+deviceId]")
    .equals([scope.storeId, scope.userId, scope.deviceId])
    .toArray();
}
