import type { PaymentScope, PendingPayment } from "./payment-recovery";

export type PaymentVerification = {
  scope: PaymentScope;
  idempotencyKey: string;
  // Exact stored command bytes, not merely the UUID. A proof for one
  // candidate must never retire a different candidate using the same UUID.
  commandDigest: string;
  status: "confirmed" | "not-found" | "mismatch" | "unresolved";
};

/** Preserve the existing IndexedDB canonical command identity byte-for-byte. */
export function serializePendingPayment(payment: PendingPayment): string {
  const { scope } = payment;
  return JSON.stringify({
    version: payment.version,
    scope: {
      storeId: scope.storeId, userId: scope.userId, operation: scope.operation, targetId: scope.targetId,
      ...(Object.hasOwn(scope, "cashSessionId") ? { cashSessionId: scope.cashSessionId } : {}),
    },
    idempotencyKey: payment.idempotencyKey, amount: payment.amount,
    method: payment.method, note: payment.note, documentId: payment.documentId,
  });
}
