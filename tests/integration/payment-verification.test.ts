import { createHash, randomUUID } from "node:crypto";
import { afterAll, expect, it, vi } from "vitest";
import "./safety";

const authState = vi.hoisted(() => ({ session: undefined as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => authState.session) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (destination: string): never => { throw new Error(`NEXT_REDIRECT:${destination}`); },
}));

import { prisma } from "@/lib/prisma";
import { recordCustomerPayment } from "@/app/(workspace)/customers/actions";
import { recordSupplierPayment } from "@/app/(workspace)/suppliers/actions";
import { verifyPendingPayment } from "@/app/(workspace)/payment-verification-actions";
import { paymentFormData, type PendingPayment } from "@/lib/payment-recovery";
import { serializePendingPayment } from "@/lib/payment-verification-contract";
import { paymentRequestFingerprint } from "@/lib/payment-request-fingerprint";

afterAll(() => prisma.$disconnect());

async function fixture() {
  const store = await prisma.store.create({ data: {
    name: randomUUID(), accountingStatus: "ACTIVE", accountingActivatedAt: new Date(),
  } });
  const employee = async (role: "OWNER" | "MANAGER" | "CASHIER") => prisma.user.create({ data: {
    storeId: store.id, name: role, email: randomUUID() + "@payment-proof.invalid", passwordHash: "test-only", role,
  } });
  const owner = await employee("OWNER");
  const customer = await prisma.customer.create({ data: { storeId: store.id, name: "Customer", balance: "100" } });
  const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Supplier", balance: "100" } });
  const till = await prisma.cashSession.create({ data: { storeId: store.id, openedByUserId: owner.id, openingAmount: "100" } });
  function login(user: {id: string; storeId: string; authVersion: number}) {
    authState.session = { user: { id: user.id, storeId: user.storeId, authVersion: user.authVersion } };
  }
  login(owner);
  const snapshot = async () => {
    const where = { storeId: store.id };
    const [customerBalance, supplierBalance, customerEntries, supplierEntries, cash, journal, audit, sessions, lines] = await Promise.all([
      prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, select: { balance: true } }),
      prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id }, select: { balance: true } }),
      prisma.customerLedgerEntry.findMany({ where, orderBy: { id: "asc" } }),
      prisma.supplierLedgerEntry.findMany({ where, orderBy: { id: "asc" } }),
      prisma.cashMovement.findMany({ where, orderBy: { id: "asc" } }),
      prisma.journalEntry.findMany({ where, orderBy: { id: "asc" } }),
      prisma.auditEvent.findMany({ where, orderBy: { id: "asc" } }),
      prisma.cashSession.findMany({ where, orderBy: { id: "asc" } }),
      prisma.journalLine.aggregate({ where: { journalEntry: where }, _sum: { debit: true, credit: true } }),
    ]);
    return { customerBalance, supplierBalance, customerEntries, supplierEntries, cash, journal, audit, sessions, lines };
  };
  return { store, owner, customer, supplier, till, snapshot, employee, login };
}

const digest = (payment: PendingPayment) => createHash("sha256").update(serializePendingPayment(payment)).digest("hex");

for (const { operation, method } of [
  { operation: "CUSTOMER_PAYMENT", method: "CARD" },
  { operation: "SUPPLIER_PAYMENT", method: "BANK_TRANSFER" },
] as const) {
  it(`PostgreSQL verifies only the exact committed ${operation} receipt and never writes`, async () => {
    const { store, owner, customer, supplier, till, snapshot } = await fixture();
    const customerOperation = operation === "CUSTOMER_PAYMENT";
    const targetId = customerOperation ? customer.id : supplier.id;
    const action = customerOperation ? recordCustomerPayment : recordSupplierPayment;
    const v1 = { storeId: store.id, userId: owner.id, operation, targetId };
    const payment: PendingPayment = {
      version: 2, scope: { ...v1, cashSessionId: till.id }, idempotencyKey: randomUUID(),
      amount: "10,00", method, note: "a note", documentId: "",
    };
    const before = await snapshot();
    expect(await verifyPendingPayment(payment)).toEqual({
      scope: payment.scope, idempotencyKey: payment.idempotencyKey, commandDigest: digest(payment), status: "not-found",
    });
    expect(await snapshot()).toEqual(before);
    expect(await action(paymentFormData(payment), payment.scope)).toMatchObject({ status: "confirmed" });
    const legacy: PendingPayment = { ...payment, version: 1, scope: v1, idempotencyKey: randomUUID() };
    await expect(action(paymentFormData(legacy))).rejects.toThrow(`NEXT_REDIRECT:/${customerOperation ? "customers" : "suppliers"}/${targetId}?payment=1`);

    await prisma.cashSession.update({ where: { id: till.id, storeId: store.id }, data: { closedAt: new Date(), closedByUserId: owner.id } });
    const committed = await snapshot();
    for (const command of [payment, legacy, { ...payment, amount: "10.00" }]) {
      expect(await verifyPendingPayment(command)).toEqual({
        scope: command.scope, idempotencyKey: command.idempotencyKey, commandDigest: digest(command), status: "confirmed",
      });
    }
    const badCommands = [
      { ...payment, amount: "11.00" },
      { ...payment, method: customerOperation ? "CASH" : "CREDIT_CARD" },
      { ...payment, note: "unrelated" },
      { ...payment, documentId: "wrong-sale-or-purchase" },
      { ...payment, scope: { ...payment.scope, cashSessionId: "" + randomUUID() } },
      { ...payment, scope: { ...payment.scope, cashSessionId: null } },
      { ...payment, version: 1 as const, scope: v1 },
    ];
    for (const command of badCommands) {
      expect(await verifyPendingPayment(command)).toEqual({
        scope: command.scope, idempotencyKey: command.idempotencyKey, commandDigest: digest(command), status: "mismatch",
      });
    }
    const neverWritten = { ...payment, idempotencyKey: randomUUID() };
    expect(await verifyPendingPayment(neverWritten)).toMatchObject({ status: "not-found", commandDigest: digest(neverWritten) });
    expect(await snapshot()).toEqual(committed);
  });
}

it("PostgreSQL verifies ledger type and signed amount, not a matching fingerprint alone", async () => {
  const { store, owner, customer, till, snapshot } = await fixture();
  const payment: PendingPayment = {
    version: 2, scope: { storeId: store.id, userId: owner.id, operation: "CUSTOMER_PAYMENT", targetId: customer.id, cashSessionId: till.id },
    idempotencyKey: randomUUID(), amount: "10.00", note: "", documentId: "", method: "CASH",
  };
  const fingerprint = paymentRequestFingerprint({
    operation: payment.scope.operation, targetId: customer.id, userId: owner.id, amount: "10.00",
    method: "CASH", note: "", documentId: "", cashSessionId: till.id,
  });
  const corrupt = await prisma.customerLedgerEntry.create({ data: {
    storeId: store.id, customerId: customer.id, userId: owner.id,
    type: "OPENING", amount: "-10.00", balanceAfter: "90.00", requestFingerprint: fingerprint, idempotencyKey: payment.idempotencyKey,
  } });
  const opening = await snapshot();
  expect(await verifyPendingPayment(payment)).toMatchObject({ status: "mismatch" });
  expect(await snapshot()).toEqual(opening);
  await prisma.customerLedgerEntry.update({ where: { id: corrupt.id }, data: { type: "PAYMENT", amount: "10.00" } });
  const positive = await snapshot();
  expect(await verifyPendingPayment(payment)).toMatchObject({ status: "mismatch" });
  expect(await snapshot()).toEqual(positive);
});

it("PostgreSQL scopes verification to authenticated store, actor, party and manager/owner roles", async () => {
  const first = await fixture();
  const other = await fixture();
  first.login(first.owner);
  const payment: PendingPayment = {
    version: 2,
    scope: { storeId: first.store.id, userId: first.owner.id, operation: "CUSTOMER_PAYMENT", targetId: first.customer.id, cashSessionId: first.till.id },
    idempotencyKey: randomUUID(), amount: "10.00", note: "private", documentId: "", method: "CASH",
  };
  expect(await recordCustomerPayment(paymentFormData(payment), payment.scope)).toMatchObject({ status: "confirmed" });
  const committed = await first.snapshot();
  const unrelated = await other.snapshot();
  expect(await verifyPendingPayment({ ...payment, scope: { ...payment.scope, targetId: other.customer.id } })).toMatchObject({ status: "not-found" });
  await expect(verifyPendingPayment({ ...payment, scope: { ...payment.scope, storeId: other.store.id } })).rejects.toThrow("INVALID_PAYMENT_VERIFICATION");
  await expect(verifyPendingPayment({ ...payment, scope: { ...payment.scope, cashSessionId: "" } })).rejects.toThrow("INVALID_PAYMENT_VERIFICATION");
  await expect(verifyPendingPayment({ ...payment, amount: "0.00" })).rejects.toThrow("INVALID_PAYMENT_VERIFICATION");

  const manager = await first.employee("MANAGER");
  first.login(manager);
  await expect(verifyPendingPayment(payment)).rejects.toThrow("INVALID_PAYMENT_VERIFICATION");
  // Forging the authenticated actor to query another employee's committed key
  // discloses neither the receipt nor whether that other employee used the key.
  const unrelatedActor = { ...payment, scope: { ...payment.scope, userId: manager.id } };
  expect(await verifyPendingPayment(unrelatedActor)).toMatchObject({ status: "not-found" });
  const managerPayment = { ...unrelatedActor, idempotencyKey: randomUUID() };
  expect(await verifyPendingPayment(managerPayment)).toMatchObject({ status: "not-found" });

  const cashier = await first.employee("CASHIER");
  first.login(cashier);
  await expect(verifyPendingPayment({ ...payment, scope: { ...payment.scope, userId: cashier.id } })).rejects.toThrow("NEXT_REDIRECT:/");
  other.login(other.owner);
  await expect(verifyPendingPayment(payment)).rejects.toThrow("INVALID_PAYMENT_VERIFICATION");
  const foreignKey = { ...payment, scope: { ...payment.scope, storeId: other.store.id, userId: other.owner.id, targetId: other.customer.id, cashSessionId: other.till.id } };
  expect(await verifyPendingPayment(foreignKey)).toMatchObject({ status: "not-found" });
  expect(await first.snapshot()).toEqual(committed);
  expect(await other.snapshot()).toEqual(unrelated);
});
