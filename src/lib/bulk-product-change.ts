export const MAX_BULK_PRODUCTS = 20_000;

export type BulkProductChange = {
  ids: string[];
  status: "keep" | "active" | "passive";
  categoryId?: string | null;
  salePrice?: string;
  purchasePrice?: string;
  vatRate?: string;
  minStock?: string;
};

export type BulkProductPreview = {
  fingerprint: string;
  selected: number;
  changed: number;
  unchanged: number;
  blocked: number;
  blockedExamples: { name: string; reason: string }[];
  vatRates: { rate: string; count: number }[];
  activating: number;
  deactivating: number;
  vatChanging: number;
};

export type BulkProductResult =
  | { ok: false; message: string }
  | { ok: true; preview: BulkProductPreview; applied: boolean };

function decimal(value: unknown, max: number, scale: number, positive = false): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > 20) throw new Error("INVALID_NUMBER");
  const normalized = value.trim().replace(",", ".");
  if (!new RegExp(`^\\d+(?:\\.\\d{1,${scale}})?$`).test(normalized)) throw new Error("INVALID_NUMBER");
  const number = Number(normalized);
  if (!Number.isFinite(number) || number > max || (positive && number <= 0)) throw new Error("INVALID_NUMBER");
  return number.toFixed(scale);
}

/** Normalize untrusted Server Action payloads. Missing fields mean unchanged. */
export function normalizeBulkProductChange(raw: unknown): BulkProductChange {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("INVALID_SELECTION");
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.ids) || !value.ids.length || value.ids.length > MAX_BULK_PRODUCTS ||
      value.ids.some(id => typeof id !== "string" || !id || id.length > 200) ||
      new Set(value.ids).size !== value.ids.length) throw new Error("INVALID_SELECTION");
  if (value.status !== "keep" && value.status !== "active" && value.status !== "passive") throw new Error("INVALID_STATUS");
  if (value.categoryId !== undefined && value.categoryId !== null &&
      (typeof value.categoryId !== "string" || !value.categoryId || value.categoryId.length > 200)) throw new Error("INVALID_CATEGORY");
  const input: BulkProductChange = {
    ids: [...value.ids].sort(),
    status: value.status,
    categoryId: value.categoryId as string | null | undefined,
    salePrice: decimal(value.salePrice, 9999999999.99, 2, true),
    purchasePrice: decimal(value.purchasePrice, 9999999999.99, 2),
    vatRate: decimal(value.vatRate, 100, 2),
    minStock: decimal(value.minStock, 999999999.999, 3),
  };
  if (input.status === "keep" && input.categoryId === undefined && input.salePrice === undefined &&
      input.purchasePrice === undefined && input.vatRate === undefined && input.minStock === undefined) throw new Error("NO_CHANGE");
  return input;
}

export function bulkActivationProblem(product: {
  name: string; salePrice: string; purchasePrice: string; vatRate: string; minStock: string; categoryValid: boolean;
}): string | null {
  if (product.name.trim().length < 2 || product.name.length > 150) return "Ürün adı kontrol edilmeli.";
  if (!product.categoryValid) return "Kategori geçersiz; geçerli bir kategori seçin.";
  try { decimal(product.salePrice, 9999999999.99, 2, true); }
  catch { return "Satış fiyatı eksik veya geçersiz."; }
  try { decimal(product.vatRate, 100, 2); }
  catch { return "KDV oranı geçersiz."; }
  try { decimal(product.purchasePrice, 9999999999.99, 2); decimal(product.minStock, 999999999.999, 3); }
  catch { return "Alış fiyatı veya minimum stok geçersiz."; }
  return null;
}
