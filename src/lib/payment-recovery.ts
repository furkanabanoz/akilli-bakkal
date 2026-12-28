export type PaymentOperation = "CUSTOMER_PAYMENT" | "SUPPLIER_PAYMENT";

export type PaymentScope = {
  storeId: string;
  userId: string;
  operation: PaymentOperation;
  targetId: string;
};

export type PendingPayment = {
  version: 1;
  scope: PaymentScope;
  idempotencyKey: string;
  amount: string;
  method: string;
  note: string;
  documentId: string;
};

export type PaymentReceipt = {
  scope: PaymentScope;
  idempotencyKey: string;
} & (
  | { status: "confirmed" }
  | { status: "rejected"; reason: "validation" | "balance" | "document" | "accountingTransition" | "session-required" }
  | { status: "unresolved"; reason: "idempotency" | "scope" }
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function samePaymentScope(left: unknown, right: PaymentScope): boolean {
  if (!left || typeof left !== "object") return false;
  const scope = left as Partial<PaymentScope>;
  return scope.storeId === right.storeId && scope.userId === right.userId
    && scope.operation === right.operation && scope.targetId === right.targetId;
}

export function paymentStorageKey(scope: PaymentScope): string {
  return `akilli-bakkal:financial-payment:v1:${JSON.stringify([scope.storeId, scope.userId, scope.operation, scope.targetId])}`;
}

export function validPendingPayment(input: unknown, scope: PaymentScope): input is PendingPayment {
  if (!input || typeof input !== "object") return false;
  const entry = input as Partial<PendingPayment>;
  const methods = scope.operation === "CUSTOMER_PAYMENT" ? ["CASH", "CARD"] : ["CASH", "BANK_TRANSFER", "DEBIT_CARD", "CREDIT_CARD"];
  const amountPattern = scope.operation === "CUSTOMER_PAYMENT"
    ? /^\d{1,10}(?:[.,]\d{1,2})?$/
    : /^(0|[1-9]\d{0,9})(?:[.,]\d{1,2})?$/;
  return entry.version === 1 && samePaymentScope(entry.scope, scope)
    && typeof entry.idempotencyKey === "string" && UUID.test(entry.idempotencyKey)
    && typeof entry.amount === "string" && amountPattern.test(entry.amount) && /[1-9]/.test(entry.amount)
    && typeof entry.method === "string" && methods.includes(entry.method)
    && typeof entry.note === "string" && entry.note.length <= 300
    && typeof entry.documentId === "string" && entry.documentId.length <= 200;
}

export function paymentFromFields(form: FormData, scope: PaymentScope, key: string): PendingPayment | null {
  const values = ["amount", "method", "note", "documentId"].map((name) => form.get(name));
  if (values.some((value) => typeof value !== "string")) return null;
  const [amount, method, note, documentId] = (values as string[]).map((value) => value.trim());
  const pending = { version: 1, scope, idempotencyKey: key, amount, method, note, documentId };
  return validPendingPayment(pending, scope) ? pending : null;
}

export function paymentFormData(payment: PendingPayment): FormData {
  const form = new FormData();
  form.set(payment.scope.operation === "CUSTOMER_PAYMENT" ? "customerId" : "supplierId", payment.scope.targetId);
  for (const name of ["idempotencyKey", "amount", "method", "note", "documentId"] as const) {
    form.set(name, payment[name]);
  }
  return form;
}

export function paymentReceiptMatches(receipt: unknown, payment: PendingPayment): receipt is PaymentReceipt {
  if (!receipt || typeof receipt !== "object") return false;
  const result = receipt as Partial<PaymentReceipt>;
  return result.idempotencyKey === payment.idempotencyKey && samePaymentScope(result.scope, payment.scope)
    && (result.status === "confirmed"
      || (result.status === "rejected" && ["validation", "balance", "document", "accountingTransition", "session-required"].includes(result.reason ?? ""))
      || (result.status === "unresolved" && ["idempotency", "scope"].includes(result.reason ?? "")));
}

export function canReleasePendingPayment(receipt: PaymentReceipt, initial: boolean): boolean {
  return receipt.status === "confirmed" || (initial && receipt.status === "rejected");
}
