import "server-only";
import { createHash } from "node:crypto";
import type { PaymentOperation } from "./payment-recovery";

type FingerprintFields = {
  operation: PaymentOperation;
  targetId: string;
  userId: string;
  amount: string; // already validated and normalized to two decimal places
  method: string; // customer method or supplier payment channel
  note: string;  // already trimmed by financial input validation
  documentId: string;
  cashSessionId?: string | null;
};

/**
 * Canonical, historical request fingerprints for both payment write actions.
 * Key names, insertion order, v1 omission and v2 explicit null MUST remain
 * byte-compatible with existing committed ledger entries.
 */
export function paymentRequestFingerprint(fields: FingerprintFields): string {
  const commonTarget = fields.operation === "CUSTOMER_PAYMENT"
    ? { customerId: fields.targetId } : { supplierId: fields.targetId };
  const paymentMethod = fields.operation === "CUSTOMER_PAYMENT"
    ? { method: fields.method } : { channel: fields.method };
  return createHash("sha256").update(JSON.stringify({
    ...commonTarget,
    userId: fields.userId,
    amount: fields.amount,
    ...paymentMethod,
    note: fields.note,
    ...(fields.documentId ? { documentId: fields.documentId } : {}),
    ...(fields.cashSessionId !== undefined ? { cashSessionId: fields.cashSessionId } : {}),
  })).digest("hex");
}
