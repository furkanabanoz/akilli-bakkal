export type PaymentOperation = "CUSTOMER_PAYMENT" | "SUPPLIER_PAYMENT";

export type PaymentScope = {
  storeId: string;
  userId: string;
  operation: PaymentOperation;
  targetId: string;
  // Undefined (absent) is the legacy v1 command; null is a v2 command
  // prepared when no till was open.
  cashSessionId?: string | null;
};

export type TillBoundPaymentScope = PaymentScope & { cashSessionId: string | null };

export type PendingPayment = {
  version: 1 | 2;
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
  | { status: "rejected"; reason: "validation" | "balance" | "document" | "accountingTransition" | "session-required" | "session-changed" }
  | { status: "unresolved"; reason: "idempotency" | "scope" | "legacy-session" }
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function samePaymentScope(left: unknown, right: PaymentScope): boolean {
  if (!left || typeof left !== "object") return false;
  const scope = left as Partial<PaymentScope>;
  return scope.storeId === right.storeId && scope.userId === right.userId
    && scope.operation === right.operation && scope.targetId === right.targetId;
}

export function hasPaymentTillBinding(scope: PaymentScope): scope is TillBoundPaymentScope {
  return Object.hasOwn(scope, "cashSessionId") && (scope.cashSessionId === null ||
    (typeof scope.cashSessionId === "string" && scope.cashSessionId.length > 0 && scope.cashSessionId.length <= 200));
}

export function validPaymentTillBinding(scope: PaymentScope): boolean {
  return !Object.hasOwn(scope, "cashSessionId") || hasPaymentTillBinding(scope);
}

export function paymentNeedsTill(operation: PaymentOperation, method: string): boolean {
  return operation === "CUSTOMER_PAYMENT" || method === "CASH";
}

export function paymentStorageKey(scope: PaymentScope): string {
  // Retain the namespace and identity across v1 upgrades and till switches.
  // A pending command carries its own original session, not the current one.
  return `akilli-bakkal:financial-payment:v1:${JSON.stringify([scope.storeId, scope.userId, scope.operation, scope.targetId])}`;
}

export function validPendingPayment(input: unknown, scope: PaymentScope): input is PendingPayment {
  if (!input || typeof input !== "object") return false;
  const entry = input as Partial<PendingPayment>;
  const methods = scope.operation === "CUSTOMER_PAYMENT" ? ["CASH", "CARD"] : ["CASH", "BANK_TRANSFER", "DEBIT_CARD", "CREDIT_CARD"];
  const amountPattern = scope.operation === "CUSTOMER_PAYMENT"
    ? /^\d{1,10}(?:[.,]\d{1,2})?$/
    : /^(0|[1-9]\d{0,9})(?:[.,]\d{1,2})?$/;
  return !!entry.scope && samePaymentScope(entry.scope, scope)
    && ((entry.version === 1 && !Object.hasOwn(entry.scope, "cashSessionId"))
      || (entry.version === 2 && hasPaymentTillBinding(entry.scope)))
    && typeof entry.idempotencyKey === "string" && UUID.test(entry.idempotencyKey)
    && typeof entry.amount === "string" && amountPattern.test(entry.amount) && /[1-9]/.test(entry.amount)
    && typeof entry.method === "string" && methods.includes(entry.method)
    && typeof entry.note === "string" && entry.note.length <= 300
    && typeof entry.documentId === "string" && entry.documentId.length <= 200;
}

export function paymentFromFields(form: FormData, scope: TillBoundPaymentScope, key: string): PendingPayment | null {
  const values = ["amount", "method", "note", "documentId"].map((name) => form.get(name));
  if (values.some((value) => typeof value !== "string")) return null;
  const [amount, method, note, documentId] = (values as string[]).map((value) => value.trim());
  const pending = { version: 2, scope, idempotencyKey: key, amount, method, note, documentId };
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
  return !!result.scope && result.idempotencyKey === payment.idempotencyKey && samePaymentScope(result.scope, payment.scope)
    && validPaymentTillBinding(result.scope)
    && Object.hasOwn(result.scope, "cashSessionId") === Object.hasOwn(payment.scope, "cashSessionId")
    && result.scope.cashSessionId === payment.scope.cashSessionId
    && (result.status === "confirmed"
      || (result.status === "rejected" && ["validation", "balance", "document", "accountingTransition", "session-required", "session-changed"].includes(result.reason ?? ""))
      || (result.status === "unresolved" && ["idempotency", "scope", "legacy-session"].includes(result.reason ?? "")));
}

export function canReleasePendingPayment(receipt: PaymentReceipt, initial: boolean): boolean {
  // A v2 command cannot be accepted in a different till. Only the server's
  // terminal original-till rejection, after matching-key/row-lock checks,
  // permits a recovered command to be released. An old v1 command is retained.
  return receipt.status === "confirmed" || (receipt.status === "rejected" &&
    (initial || (hasPaymentTillBinding(receipt.scope) &&
      (receipt.reason === "session-changed" ||
        (receipt.reason === "session-required" && receipt.scope.cashSessionId === null)))));
}
