export const unitLabels: Record<string, string> = {
  PIECE: "Adet",
  KG: "Kilogram",
  GRAM: "Gram",
  LITER: "Litre",
  METER: "Metre",
};

export const unitShort: Record<string, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "g",
  LITER: "L",
  METER: "m",
};

export const movementTypeLabels: Record<string, string> = {
  INITIAL: "İlk kayıt",
  SALE: "Satış",
  PURCHASE: "Alım",
  RETURN: "İade",
  ADJUSTMENT: "Düzeltme",
  MANUAL_IN: "Manuel giriş",
  MANUAL_OUT: "Manuel çıkış",
};

export function formatQty(value: unknown, unit?: string) {
  const text = Number(value).toLocaleString("tr-TR", {
    maximumFractionDigits: 3,
  });
  return unit ? `${text} ${unitShort[unit] ?? ""}`.trim() : text;
}

export function formatMoney(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}