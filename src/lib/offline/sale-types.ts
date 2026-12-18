export type OfflineTenderMethod =
  | "CASH"
  | "CARD"
  | "CREDIT";

export type OfflinePaymentMethod =
  | OfflineTenderMethod
  | "MIXED";

export interface OfflineSaleItem {
  productId: string;
  quantity: number;
}

export interface OfflinePaymentSplit {
  method: OfflineTenderMethod;
  amount: string;
}

export interface OfflineSalePayload {
  financialSnapshot: OfflineSaleFinancialSnapshot;
  items: OfflineSaleItem[];
  paymentMethod: OfflinePaymentMethod;
  customerId?: string;
  discountInput: string;
  cashReceivedInput: string;
  paymentSplitsInput?: OfflinePaymentSplit[];
}

export interface OfflineSaleRequest {
  idempotencyKey: string;
  cashSessionId: string;
  payload: OfflineSalePayload;
}

export interface ScopedOfflineSaleRequest
  extends OfflineSaleRequest {
  storeId: string;
  userId: string;
  deviceId: string;
}

export interface OfflineSalePriceSnapshot {
  productId: string;
  unitPrice: string;
  vatRate: string;
}

export interface OfflineSaleFinancialSnapshot {
  campaign?: { token: string; expiresAt: number; discounts: { productId: string; discount: string }[] };
  products: OfflineSalePriceSnapshot[];
  subtotal: string;
  discountTotal: string;
  total: string;
}
