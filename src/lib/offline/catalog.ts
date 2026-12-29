import { getOfflineDb } from "./db";
import type { PackageBarcode } from "../product-barcodes";
import { packageFactor } from "../packaging";
import { getScopeKey } from "./scope";
import type { OfflineScope } from "./types";
import type {
  OfflineProduct,
  OfflineCategory,
  OfflineCustomer,
  OfflineSupplier,
  OfflineCashSession,
} from "./catalog-types";

interface ServerCatalogProduct {
  id: string;
  name: string;
  salePrice: string;
  purchasePrice: string | null;
  vatRate: string;
  minStock: string;
  active: boolean;
  categoryId: string | null;
  categoryName: string | null;
  unit: string;
  quantity: string;
  averageCost: string | null;
  inventoryValue: string | null;
  barcodes: string[];
  packageBarcodes?: PackageBarcode[];
  updatedAt: string;
}

interface ServerCatalogCategory {
  id: string;
  name: string;
  updatedAt: string;
}

interface ServerCatalogCustomer {
  creditLimit?: string | null;
  id: string;
  name: string;
  balance?: string;
}

interface ServerCatalogSupplier {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  active: boolean;
  balance: string;
  updatedAt: string;
}

interface ServerCatalog {
  favoriteProductIds?: string[];
  schemaVersion: number;
  generatedAt: string;
  commercialWriteUntil?: string | null;
  scope: {
    storeId: string;
    userId: string;
    role: string;
  };
  products: ServerCatalogProduct[];
  categories: ServerCatalogCategory[];
  customers: ServerCatalogCustomer[];
  suppliers: ServerCatalogSupplier[];
  cashSession: {
    id: string;
    openingAmount: string;
    openedAt: string;
    activityVersion: number;
  } | null;
}

export async function getOfflineCashSession(
  scope: OfflineScope,
): Promise<OfflineCashSession | null> {
  const session = await getOfflineDb()
    .cashSessions
    .where("[storeId+userId+deviceId]")
    .equals(getScopeKey(scope))
    .first();

  return session ?? null;
}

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
      product.active &&
      (product.barcodes.includes(normalized) || product.packageBarcodes?.some(pack => pack.barcode === normalized)),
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

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 500
  );
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isValidDecimal(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 40 &&
    /^-?\d+(?:\.\d+)?$/.test(value) &&
    Number.isFinite(Number(value))
  );
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 50 &&
    Number.isFinite(Date.parse(value))
  );
}

function validateCatalog(
  value: unknown,
  scope: OfflineScope,
): ServerCatalog {
  if (!isRecord(value)) {
    throw new Error("INVALID_CATALOG_RESPONSE");
  }

  const catalog = value as unknown as ServerCatalog;

  if (
    catalog.schemaVersion !== 1 ||
    !isValidDate(catalog.generatedAt) ||
    (catalog.commercialWriteUntil != null && !isValidDate(catalog.commercialWriteUntil)) ||
    !isRecord(catalog.scope) ||
    catalog.scope.storeId !== scope.storeId ||
    catalog.scope.userId !== scope.userId ||
    !isNonEmptyString(catalog.scope.role) ||
    !Array.isArray(catalog.products) ||
    !Array.isArray(catalog.categories) ||
    !Array.isArray(catalog.customers) ||
    !Array.isArray(catalog.suppliers)
  ) {
    throw new Error("INVALID_CATALOG_RESPONSE");
  }

  const productIds = new Set<string>();
  const barcodes = new Set<string>();

  for (const product of catalog.products) {
    if (
      !isRecord(product) ||
      !isNonEmptyString(product.id) ||
      productIds.has(product.id) ||
      !isNonEmptyString(product.name) ||
      typeof product.active !== "boolean" ||
      !isValidDecimal(product.salePrice) ||
      (
        product.purchasePrice !== null &&
        !isValidDecimal(product.purchasePrice)
      ) ||
      !isValidDecimal(product.vatRate) ||
      !isValidDecimal(product.minStock) ||
      !isValidDecimal(product.quantity) ||
      (
        product.averageCost !== null &&
        !isValidDecimal(product.averageCost)
      ) ||
      (
        product.inventoryValue !== null &&
        !isValidDecimal(product.inventoryValue)
      ) ||
      !isNullableString(product.categoryId) ||
      !isNullableString(product.categoryName) ||
      !isNonEmptyString(product.unit) ||
      !Array.isArray(product.barcodes) ||
      !product.barcodes.every(
        (barcode) =>
          isNonEmptyString(barcode) &&
          barcode.length <= 200,
      ) ||
      !isValidDate(product.updatedAt)
    ) {
      throw new Error("INVALID_CATALOG_PRODUCT");
    }

    productIds.add(product.id);

    for (const barcode of product.barcodes) {
      if (barcodes.has(barcode)) {
        throw new Error("DUPLICATE_CATALOG_BARCODE");
      }

      barcodes.add(barcode);
    }
    if (product.packageBarcodes !== undefined) {
      if (!Array.isArray(product.packageBarcodes)) throw new Error("INVALID_CATALOG_PRODUCT");
      for (const pack of product.packageBarcodes) {
        if (!isRecord(pack) || !isNonEmptyString(pack.barcode) || !isNonEmptyString(pack.packageId) || !isNonEmptyString(pack.name) ||
          !isValidDecimal(pack.baseQuantity) || pack.baseUnitSnapshot !== product.unit || barcodes.has(pack.barcode)) throw new Error("INVALID_CATALOG_PRODUCT");
        try { packageFactor(pack.baseQuantity, product.unit); } catch { throw new Error("INVALID_CATALOG_PRODUCT"); }
        barcodes.add(pack.barcode);
      }
    }
  }

  const categoryIds = new Set<string>();

  for (const category of catalog.categories) {
    if (
      !isRecord(category) ||
      !isNonEmptyString(category.id) ||
      categoryIds.has(category.id) ||
      !isNonEmptyString(category.name) ||
      !isValidDate(category.updatedAt)
    ) {
      throw new Error("INVALID_CATALOG_CATEGORY");
    }

    categoryIds.add(category.id);
  }

  const customerIds = new Set<string>();

  for (const customer of catalog.customers) {
    if (
      !isRecord(customer) ||
      !isNonEmptyString(customer.id) ||
      customerIds.has(customer.id) ||
      !isNonEmptyString(customer.name) ||
      (customer.balance !== undefined && (typeof customer.balance !== "string" || !/^-?\d+(\.\d{1,2})?$/.test(customer.balance))) ||
      (customer.creditLimit != null && (typeof customer.creditLimit !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(customer.creditLimit)))
    ) {
      throw new Error("INVALID_CATALOG_CUSTOMER");
    }

    customerIds.add(customer.id);
  }

  const supplierIds = new Set<string>();

  for (const supplier of catalog.suppliers) {
    if (
      !isRecord(supplier) ||
      !isNonEmptyString(supplier.id) ||
      supplierIds.has(supplier.id) ||
      !isNonEmptyString(supplier.name) ||
      !isNullableString(supplier.phone) ||
      !isNullableString(supplier.email) ||
      typeof supplier.active !== "boolean" ||
      !isValidDecimal(supplier.balance) ||
      !isValidDate(supplier.updatedAt)
    ) {
      throw new Error("INVALID_CATALOG_SUPPLIER");
    }

    supplierIds.add(supplier.id);
  }

  if (
    catalog.cashSession !== null &&
    (
      !isRecord(catalog.cashSession) ||
      !isNonEmptyString(catalog.cashSession.id) ||
      !isValidDecimal(catalog.cashSession.openingAmount) ||
      !isValidDate(catalog.cashSession.openedAt) ||
      !Number.isSafeInteger(
        catalog.cashSession.activityVersion,
      ) ||
      catalog.cashSession.activityVersion < 0
    )
  ) {
    throw new Error("INVALID_CATALOG_CASH_SESSION");
  }

  return catalog;
}

export async function syncOfflineCatalog(
  scope: OfflineScope,
): Promise<{
  productCount: number;
  categoryCount: number;
  customerCount: number;
  supplierCount: number;
  generatedAt: string;
}> {
  const initialOperations = await getOfflineDb().operations
    .where("[storeId+userId+deviceId]")
    .equals([scope.storeId, scope.userId, scope.deviceId])
    .toArray();

  if (initialOperations.some(op => op.status !== "SYNCED" && op.status !== "CONFLICT")) {
    throw new Error("OFFLINE_CATALOG_PENDING_OPERATIONS");
  }

  const initialIds = new Set(initialOperations.map(op => op.id));

  const response = await fetch("/api/offline/catalog", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    if (response.status === 403) {
      const denial = await response.json().catch(() => null);
      if (denial?.error === "SAAS_READ_ONLY" || denial?.error === "SAAS_MODULE_UNAVAILABLE") {
        await getOfflineDb().cashSessions.where("[storeId+userId+deviceId]")
          .equals(getScopeKey(scope)).modify({ commercialWriteUntil: new Date(0).toISOString() });
      }
    }
    throw new Error(
      response.status === 401
        ? "OFFLINE_CATALOG_UNAUTHORIZED"
        : response.status === 403
          ? "OFFLINE_CATALOG_FORBIDDEN"
          : "OFFLINE_CATALOG_DOWNLOAD_FAILED",
    );
  }

  const catalog = validateCatalog(
    await response.json(),
    scope,
  );

  const products: OfflineProduct[] =
    catalog.products.map((product) => ({
      ...product,
      storeId: scope.storeId,
      userId: scope.userId,
      deviceId: scope.deviceId,
    }));

  const categories: OfflineCategory[] =
    catalog.categories.map((category) => ({
      ...category,
      storeId: scope.storeId,
      userId: scope.userId,
      deviceId: scope.deviceId,
    }));

  const customers: OfflineCustomer[] =
    catalog.customers.map((customer) => ({
      ...customer,
      storeId: scope.storeId,
      userId: scope.userId,
      deviceId: scope.deviceId,
    }));

  const suppliers: OfflineSupplier[] =
    catalog.suppliers.map((supplier) => ({
      ...supplier,
      storeId: scope.storeId,
      userId: scope.userId,
      deviceId: scope.deviceId,
    }));

  const cashSession: OfflineCashSession | null =
    catalog.cashSession
      ? {
          ...catalog.cashSession,
          storeId: scope.storeId,
          userId: scope.userId,
          deviceId: scope.deviceId,
          lastVerifiedAt: new Date().toISOString(),
          commercialWriteUntil: catalog.commercialWriteUntil ?? null,
        }
      : null;

  const db = getOfflineDb();

  const key = [
    scope.storeId,
    scope.userId,
    scope.deviceId,
  ];

  await db.transaction(
    "rw",
    [
      db.products,
      db.categories,
      db.customers,
      db.suppliers,
      db.cashSessions,
      db.operations,
      db.posFavorites,
    ],
    async () => {
      const operations = await db.operations
        .where("[storeId+userId+deviceId]")
        .equals(key)
        .toArray();

      if (operations.some((operation) =>
        operation.status !== "SYNCED" && operation.status !== "CONFLICT"
      )) {
        throw new Error("OFFLINE_CATALOG_PENDING_OPERATIONS");
      }

      if (
        operations.length !== initialIds.size ||
        operations.some(op => !initialIds.has(op.id))
      ) {
        throw new Error("OFFLINE_CATALOG_CHANGED_DURING_DOWNLOAD");
      }

      await db.products
        .where("[storeId+userId+deviceId]")
        .equals(key)
        .delete();

      await db.categories
        .where("[storeId+userId+deviceId]")
        .equals(key)
        .delete();

      await db.customers
        .where("[storeId+userId+deviceId]")
        .equals(key)
        .delete();

      await db.suppliers
        .where("[storeId+userId+deviceId]")
        .equals(key)
        .delete();

      await db.cashSessions
        .where("[storeId+userId+deviceId]")
        .equals(key)
        .delete();

      await db.products.bulkPut(products);
      await db.categories.bulkPut(categories);
      await db.customers.bulkPut(customers);
      if (catalog.favoriteProductIds !== undefined) {
        if (!Array.isArray(catalog.favoriteProductIds) || catalog.favoriteProductIds.length > 100 ||
          catalog.favoriteProductIds.some((id) => typeof id !== "string")) throw new Error("INVALID_OFFLINE_FAVORITES");
        await db.posFavorites.put({ storeId: scope.storeId, productIds: catalog.favoriteProductIds });
      }
      await db.suppliers.bulkPut(suppliers);

      if (cashSession) {
        await db.cashSessions.put(cashSession);
      }

      const reconciledAt = new Date().toISOString();

      for (const operation of operations) {
        if (operation.status !== "SYNCED") continue;
        await db.operations.update(operation.id, {
          catalogReconciledAt: reconciledAt,
        });
      }
    },
  );

  return {
    productCount: products.length,
    categoryCount: categories.length,
    customerCount: customers.length,
    supplierCount: suppliers.length,
    generatedAt: catalog.generatedAt,
  };
}
