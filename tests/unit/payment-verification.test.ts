import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { PendingPayment } from "@/lib/payment-recovery";
import { paymentRequestFingerprint } from "@/lib/payment-request-fingerprint";
import { serializePendingPayment } from "@/lib/payment-verification-contract";

vi.mock("server-only", () => ({}));

const hash = (value: object) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

describe("payment request fingerprint compatibility", () => {
  const cases = [
    { doc: "", cashSessionId: undefined },
    { doc: "sale-or-purchase", cashSessionId: undefined },
    { doc: "", cashSessionId: null },
    { doc: "sale-or-purchase", cashSessionId: "original-till" },
  ];
  for (const { doc, cashSessionId } of cases) {
    it(`preserves historical customer and supplier fingerprint bytes (${doc || "no-doc"}, ${cashSessionId})`, () => {
      const common = { targetId: "party", userId: "employee", amount: "10.25", note: "note", documentId: doc, cashSessionId };
      expect(paymentRequestFingerprint({ ...common, operation: "CUSTOMER_PAYMENT", method: "CARD" })).toBe(hash({
        customerId: "party", userId: "employee", amount: "10.25", method: "CARD", note: "note",
        ...(doc ? { documentId: doc } : {}),
        ...(cashSessionId !== undefined ? { cashSessionId } : {}),
      }));
      expect(paymentRequestFingerprint({ ...common, operation: "SUPPLIER_PAYMENT", method: "BANK_TRANSFER" })).toBe(hash({
        supplierId: "party", userId: "employee", amount: "10.25", channel: "BANK_TRANSFER", note: "note",
        ...(doc ? { documentId: doc } : {}),
        ...(cashSessionId !== undefined ? { cashSessionId } : {}),
      }));
    });
  }
});

it("preserves exact existing serialized IndexedDB command bytes and binds the whole proof", () => {
  const pending: PendingPayment = {
    version: 2,
    scope: { storeId: "store", userId: "user", operation: "CUSTOMER_PAYMENT", targetId: "customer", cashSessionId: null },
    idempotencyKey: "e6d0a87a-bd40-4c78-a1b2-120b1f8027ad",
    amount: "10,00", method: "CASH", note: "note", documentId: "",
  };
  expect(serializePendingPayment(pending)).toBe('{"version":2,"scope":{"storeId":"store","userId":"user","operation":"CUSTOMER_PAYMENT","targetId":"customer","cashSessionId":null},"idempotencyKey":"e6d0a87a-bd40-4c78-a1b2-120b1f8027ad","amount":"10,00","method":"CASH","note":"note","documentId":""}');
  const digest = (command: PendingPayment) => createHash("sha256").update(serializePendingPayment(command)).digest("hex");
  expect(digest(pending)).not.toBe(digest({ ...pending, amount: "10.00" }));
  expect(digest(pending)).not.toBe(digest({ ...pending, note: "different note" }));
  const { cashSessionId: _, ...legacy } = pending.scope;
  void _;
  expect(digest(pending)).not.toBe(digest({ ...pending, version: 1, scope: legacy }));
});
