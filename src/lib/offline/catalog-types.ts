import type { OfflineScope } from "./types";
import type { PackageBarcode } from "../product-barcodes";

export interface OfflineProduct extends OfflineScope {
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

export interface OfflineCategory extends OfflineScope {
  id: string;
  name: string;
  updatedAt: string;
}

export interface OfflineCustomer extends OfflineScope {
  creditLimit?: string | null;
  id: string;
  name: string;
  balance?: string;
}

export interface OfflineSupplier extends OfflineScope {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  active: boolean;
  balance: string;
  updatedAt: string;
}

export interface OfflineCashSession extends OfflineScope {
  id: string;
  openingAmount: string;
  openedAt: string;
  activityVersion: number;
  lastVerifiedAt: string;
  /** Server-projected window for the local UX; never a server authorization credential. */
  commercialWriteUntil?: string | null;
}
