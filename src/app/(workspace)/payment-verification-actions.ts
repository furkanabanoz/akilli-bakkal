"use server";

import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { validPendingPayment, hasPaymentTillBinding, type PaymentScope, type PendingPayment } from "@/lib/payment-recovery";
import { serializePendingPayment, type PaymentVerification } from "@/lib/payment-verification-contract";
import { paymentRequestFingerprint } from "@/lib/payment-request-fingerprint";

/**
 * Verify an already committed, precisely matching ledger receipt. Never
 * dispatch a payment, lock a cash session, change a balance, or post a journal.
 * An absent row is NOT evidence that an in-flight request cannot still commit.
 */
export async function verifyPendingPayment(input: unknown): Promise<PaymentVerification> {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"]);
  if (!input || typeof input !== "object") throw new Error("INVALID_PAYMENT_VERIFICATION");
  const proposed = (input as Partial<PendingPayment>).scope;
  if (!proposed || typeof proposed !== "object" ||
      proposed.storeId !== user.storeId || proposed.userId !== user.id ||
      (proposed.operation !== "CUSTOMER_PAYMENT" && proposed.operation !== "SUPPLIER_PAYMENT") ||
      typeof proposed.targetId !== "string" || !proposed.targetId ||
      proposed.targetId.length > 200 || proposed.targetId !== proposed.targetId.trim()) {
    throw new Error("INVALID_PAYMENT_VERIFICATION");
  }
  const scope: PaymentScope = {
    storeId: user.storeId,
    userId: user.id,
    operation: proposed.operation,
    targetId: proposed.targetId,
    ...(hasPaymentTillBinding(proposed) ? { cashSessionId: proposed.cashSessionId } : {}),
  };
  // Validate own-property v1/v2 till binding and the full command shape.
  if (!validPendingPayment(input, scope)) throw new Error("INVALID_PAYMENT_VERIFICATION");
  const payment = input;
  const amount = new Prisma.Decimal(payment.amount.replace(",", "."));
  if (!amount.greaterThan(0) || amount.greaterThan("9999999999.99")) {
    throw new Error("INVALID_PAYMENT_VERIFICATION");
  }
  const commandDigest = createHash("sha256").update(serializePendingPayment(payment)).digest("hex");
  const receiptBase = { scope, idempotencyKey: payment.idempotencyKey, commandDigest };
  const fingerprint = paymentRequestFingerprint({
    operation: scope.operation,
    targetId: scope.targetId,
    userId: scope.userId,
    amount: amount.toFixed(2),
    method: payment.method,
    note: payment.note.trim(),
    documentId: payment.documentId.trim(),
    cashSessionId: scope.cashSessionId,
  });
  try {
    // Restrict by actor + target as well as store/key; don't disclose whether
    // a same-key row exists for another party or employee. Check related party
    // store too, not just the denormalized ledger store.
    const where = { storeId: scope.storeId, userId: scope.userId, idempotencyKey: payment.idempotencyKey };
    const select = { type: true, amount: true, requestFingerprint: true } as const;
    const row = scope.operation === "CUSTOMER_PAYMENT"
      ? await prisma.customerLedgerEntry.findFirst({ where: {
          ...where, customerId: scope.targetId, customer: { storeId: scope.storeId },
        }, select })
      : await prisma.supplierLedgerEntry.findFirst({ where: {
          ...where, supplierId: scope.targetId, supplier: { storeId: scope.storeId },
        }, select });
    if (!row) return { ...receiptBase, status: "not-found" };
    return {
      ...receiptBase,
      status: row.type === "PAYMENT" && row.requestFingerprint === fingerprint && row.amount.equals(amount.negated())
        ? "confirmed" : "mismatch",
    };
  } catch {
    // No underlying DB details or row fields in an uncertain receipt.
    return { ...receiptBase, status: "unresolved" };
  }
}
