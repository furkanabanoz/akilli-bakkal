import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canRetireSharedPayment, paymentVerificationMatches, serializePendingPayment } from "@/lib/payment-recovery-store";
import { type PaymentReceipt, type PendingPayment, type TillBoundPaymentScope } from "@/lib/payment-recovery";
import type { PaymentVerification } from "@/lib/payment-verification-contract";

const scope: TillBoundPaymentScope = { storeId: "store", userId: "owner", targetId: "customer", operation: "CUSTOMER_PAYMENT", cashSessionId: "till-A" };
const payment: PendingPayment = {
  version: 2, scope, idempotencyKey: "0ea68e40-0be7-4a77-8da8-5670bc31c745",
  amount: "10.00", method: "CASH", note: "test", documentId: "",
};
const receipt = { scope, idempotencyKey: payment.idempotencyKey };

describe("shared payment durable identity and retirement", () => {
  it("canonicalizes equivalent legacy JSON object order but never conflates a new till, amount, UUID or version", () => {
    const reordered = { documentId: "", note: "test", method: "CASH", amount: "10.00", idempotencyKey: payment.idempotencyKey,
      scope: { cashSessionId: "till-A", operation: "CUSTOMER_PAYMENT" as const, targetId: "customer", userId: "owner", storeId: "store" }, version: 2 as const };
    expect(serializePendingPayment(reordered)).toBe(serializePendingPayment(payment));
    for (const changed of [
      { ...payment, amount: "10.01" },
      { ...payment, scope: { ...scope, cashSessionId: "till-B" } },
      { ...payment, idempotencyKey: "d2eded6b-bbcb-486f-a6a8-a8f337aa868a" },
      { ...payment, version: 1 as const },
    ]) expect(serializePendingPayment(changed)).not.toBe(serializePendingPayment(payment));
  });

  it("allows a sole uninterrupted rejection, never a stale initial rejection after another tab reserves", () => {
    const rejected: PaymentReceipt = { ...receipt, status: "rejected", reason: "balance" };
    expect(canRetireSharedPayment(rejected, 1, 1)).toBe(true);
    expect(canRetireSharedPayment(rejected, 1, 2)).toBe(false);
    expect(canRetireSharedPayment(rejected, 2, 2)).toBe(false);
    expect(canRetireSharedPayment(rejected, 0, 1)).toBe(false);
    expect(canRetireSharedPayment(rejected, 3, 2)).toBe(false);
  });

  it("accepts a confirmed same-command receipt from any recorded attempt and terminal rejection only from the latest", () => {
    const confirmed: PaymentReceipt = { ...receipt, status: "confirmed" };
    const closed: PaymentReceipt = { ...receipt, status: "rejected", reason: "session-changed" };
    expect(canRetireSharedPayment(confirmed, 1, 3)).toBe(true);
    expect(canRetireSharedPayment(closed, 1, 3)).toBe(false);
    expect(canRetireSharedPayment(closed, 3, 3)).toBe(true);
    const legacyScope = { operation: "CUSTOMER_PAYMENT" as const, storeId: "store", userId: "owner", targetId: "customer" };
    expect(canRetireSharedPayment({ ...closed, scope: legacyScope }, 3, 3)).toBe(false);
    expect(canRetireSharedPayment({ ...receipt, status: "unresolved", reason: "idempotency" }, 3, 3)).toBe(false);
  });

  it("binds server verification to every command byte and the original till, not just a UUID", () => {
    const digest = createHash("sha256").update(serializePendingPayment(payment)).digest("hex");
    const proof: PaymentVerification = { ...receipt, status: "confirmed", commandDigest: digest };
    expect(paymentVerificationMatches(proof, payment, digest)).toBe(true);
    for (const status of ["not-found", "mismatch", "unresolved"] as const) {
      expect(paymentVerificationMatches({ ...proof, status }, payment, digest)).toBe(true);
    }
    expect(paymentVerificationMatches({ ...proof, status: "rejected" }, payment, digest)).toBe(false);
    expect(paymentVerificationMatches({ ...proof, commandDigest: undefined }, payment, digest)).toBe(false);
    expect(paymentVerificationMatches({ ...proof, scope: { ...scope, cashSessionId: "till-B" } }, payment, digest)).toBe(false);
    expect(paymentVerificationMatches({ ...proof, scope: { ...scope, userId: "another-user" } }, payment, digest)).toBe(false);
    const altered = { ...payment, note: "another request with the same UUID" };
    const alteredDigest = createHash("sha256").update(serializePendingPayment(altered)).digest("hex");
    expect(paymentVerificationMatches(proof, altered, alteredDigest)).toBe(false);
    expect(paymentVerificationMatches(proof, payment, "invalid-digest")).toBe(false);
  });
});
