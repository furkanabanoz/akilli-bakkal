import { describe, expect, it } from "vitest";
import {
  canReleasePendingPayment, paymentFormData, paymentFromFields, paymentReceiptMatches,
  paymentStorageKey, validPendingPayment, paymentNeedsTill, type PaymentReceipt, type TillBoundPaymentScope,
} from "@/lib/payment-recovery";

const scope: TillBoundPaymentScope = {
  storeId: "store-1", userId: "owner-1", operation: "CUSTOMER_PAYMENT", targetId: "customer-1", cashSessionId: "till-A",
};
const key = "0ea68e40-0be7-4a77-8da8-5670bc31c745";

function sampleForm() {
  const form = new FormData();
  form.set("amount", " 12,34 ");
  form.set("method", "CARD");
  form.set("note", " not ");
  form.set("documentId", "document-1");
  // Target and key are controlled by the recovery scope, not form fields.
  form.set("customerId", "other-customer");
  form.set("idempotencyKey", "other-key");
  return form;
}

describe("financial payment recovery", () => {
  it("preserves exact normalized payment payload and scope across JSON round trip", () => {
    const payment = paymentFromFields(sampleForm(), scope, key)!;
    expect(payment).not.toBeNull();
    expect(payment.version).toBe(2);
    const restored: unknown = JSON.parse(JSON.stringify(payment));
    expect(validPendingPayment(restored, scope)).toBe(true);
    if (!validPendingPayment(restored, scope)) throw new Error("invalid state");
    expect(Object.fromEntries(paymentFormData(restored))).toEqual({
      customerId: scope.targetId, idempotencyKey: key, amount: "12,34", method: "CARD", note: "not", documentId: "document-1",
    });
  });
  it("isolates store, user, operation and target", () => {
    const payment = paymentFromFields(sampleForm(), scope, key)!;
    for (const other of [
      { ...scope, storeId: "store-2" },
      { ...scope, userId: "owner-2" },
      { ...scope, operation: "SUPPLIER_PAYMENT" as const },
      { ...scope, targetId: "customer-2" },
    ]) {
      expect(paymentStorageKey(other)).not.toBe(paymentStorageKey(scope));
      expect(validPendingPayment(payment, other)).toBe(false);
    }
  });
  it("rejects malformed, zero, overprecise and unapproved payment methods", () => {
    const form = sampleForm();
    for (const amount of ["0", "0,00", "-1", "1.001", "10000000000", "1e2"]) {
      form.set("amount", amount);
      expect(paymentFromFields(form, scope, key)).toBeNull();
    }
    form.set("amount", "10");
    form.set("method", "BANK_TRANSFER");
    expect(paymentFromFields(form, scope, key)).toBeNull();
    const supplier = { ...scope, operation: "SUPPLIER_PAYMENT" as const, targetId: "supplier-1" };
    const payment = paymentFromFields(form, supplier, key)!;
    expect(paymentFormData(payment).get("supplierId")).toBe("supplier-1");
    expect(paymentFormData(payment).get("customerId")).toBeNull();
    expect(validPendingPayment({ ...payment, idempotencyKey: "bad" }, supplier)).toBe(false);
    expect(validPendingPayment({ ...payment, note: "a".repeat(301) }, supplier)).toBe(false);
  });
  it("accepts only a receipt bound to this command scope and UUID", () => {
    const payment = paymentFromFields(sampleForm(), scope, key)!;
    const receipt: PaymentReceipt = { scope, idempotencyKey: key, status: "confirmed" };
    expect(paymentReceiptMatches(receipt, payment)).toBe(true);
    expect(paymentReceiptMatches({ ...receipt, scope: { ...scope, cashSessionId: "till-B" } }, payment)).toBe(false);
    expect(paymentReceiptMatches({ ...receipt, scope: { ...scope, cashSessionId: undefined } }, payment)).toBe(false);
    expect(paymentReceiptMatches({ ...receipt, idempotencyKey: "wrong" }, payment)).toBe(false);
    expect(paymentReceiptMatches({ ...receipt, scope: { ...scope, userId: "other" } }, payment)).toBe(false);
    expect(paymentReceiptMatches({ payment: "1" }, payment)).toBe(false);
    expect(paymentReceiptMatches({ ...receipt, status: "rejected", reason: "unknown" }, payment)).toBe(false);
  });
  it("retains unresolved results and every rejection after a potentially lost request", () => {
    const receipt = { scope, idempotencyKey: key };
    expect(canReleasePendingPayment({ ...receipt, status: "confirmed" }, false)).toBe(true);
    expect(canReleasePendingPayment({ ...receipt, status: "rejected", reason: "balance" }, true)).toBe(true);
    expect(canReleasePendingPayment({ ...receipt, status: "rejected", reason: "balance" }, false)).toBe(false);
    expect(canReleasePendingPayment({ ...receipt, status: "unresolved", reason: "idempotency" }, true)).toBe(false);
    expect(canReleasePendingPayment({ ...receipt, status: "unresolved", reason: "scope" }, false)).toBe(false);
    expect(canReleasePendingPayment({ ...receipt, status: "rejected", reason: "session-changed" }, false)).toBe(true);
    expect(canReleasePendingPayment({ ...receipt, status: "rejected", reason: "session-required" }, false)).toBe(false);
    expect(canReleasePendingPayment({ ...receipt, status: "rejected", reason: "session-required", scope: { ...scope, cashSessionId: null } }, false)).toBe(true);
    expect(canReleasePendingPayment({ ...receipt, status: "unresolved", reason: "legacy-session" }, false)).toBe(false);
  });
  it("finds v1 and v2 commands under the stable identity key after a till change, without rebinding", () => {
    const { cashSessionId: originalTill, ...legacyScope } = scope;
    const currentScope = { ...scope, cashSessionId: "till-B" };
    const payment = paymentFromFields(sampleForm(), scope, key)!;
    expect(originalTill).toBe("till-A");
    expect(paymentStorageKey(scope)).toBe(paymentStorageKey(currentScope));
    expect(paymentStorageKey(legacyScope)).toBe(paymentStorageKey(currentScope));
    expect(validPendingPayment(payment, currentScope)).toBe(true);
    expect(payment.scope.cashSessionId).toBe("till-A");
    const legacy = { ...payment, version: 1, scope: legacyScope };
    expect(validPendingPayment(legacy, currentScope)).toBe(true);
    expect(validPendingPayment({ ...legacy, version: 2 }, currentScope)).toBe(false);
    expect(validPendingPayment({ ...payment, version: 1 }, currentScope)).toBe(false);
    expect(validPendingPayment({ ...payment, scope: { ...scope, cashSessionId: "" } }, currentScope)).toBe(false);
    expect(paymentReceiptMatches({ scope: legacyScope, idempotencyKey: key, status: "confirmed" }, payment)).toBe(false);
    expect(canReleasePendingPayment({ scope: legacyScope, idempotencyKey: key, status: "rejected", reason: "session-changed" }, false)).toBe(false);
  });
  it("requires a till for customer cash/card and supplier cash, not supplier bank/card", () => {
    expect(paymentNeedsTill("CUSTOMER_PAYMENT", "CARD")).toBe(true);
    expect(paymentNeedsTill("CUSTOMER_PAYMENT", "CASH")).toBe(true);
    expect(paymentNeedsTill("SUPPLIER_PAYMENT", "CASH")).toBe(true);
    for (const method of ["BANK_TRANSFER", "DEBIT_CARD", "CREDIT_CARD"]) {
      expect(paymentNeedsTill("SUPPLIER_PAYMENT", method)).toBe(false);
    }
  });
});
