import { randomUUID } from "node:crypto";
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
import { closeCashSession } from "@/app/(workspace)/cash/actions";
import type { PaymentScope, TillBoundPaymentScope } from "@/lib/payment-recovery";

afterAll(() => prisma.$disconnect());

async function fixture() {
  const store = await prisma.store.create({ data: {
    name: randomUUID(), accountingStatus: "ACTIVE", accountingActivatedAt: new Date(),
  } });
  const owner = await prisma.user.create({ data: {
    storeId: store.id, name: "Till recovery owner", email: randomUUID() + "@till.invalid",
    passwordHash: "test-only", role: "OWNER",
  } });
  const customer = await prisma.customer.create({ data: { storeId: store.id, name: "Customer", balance: "100" } });
  const supplier = await prisma.supplier.create({ data: { storeId: store.id, name: "Supplier", balance: "100" } });
  const startTill = () => prisma.cashSession.create({ data: {
    storeId: store.id, openedByUserId: owner.id, openingAmount: "100",
  } });
  const closeTill = (id: string) => prisma.cashSession.update({ where: { id, storeId: store.id }, data: {
    closedAt: new Date(), closedByUserId: owner.id,
  } });
  authState.session = { user: { id: owner.id, storeId: store.id, authVersion: owner.authVersion } };
  return { store, owner, customer, supplier, startTill, closeTill };
}

const channels = [
  { operation: "CUSTOMER_PAYMENT", method: "CASH" },
  { operation: "CUSTOMER_PAYMENT", method: "CARD" },
  { operation: "SUPPLIER_PAYMENT", method: "CASH" },
] as const;

for (const { operation, method } of channels) {
  it(`PostgreSQL enforces original till after response loss and preserves legacy matching receipts for ${operation} ${method}`, async () => {
    const { store, owner, customer, supplier, startTill, closeTill } = await fixture();
    const tillA = await startTill();
    const customerPayment = operation === "CUSTOMER_PAYMENT";
    const targetId = customerPayment ? customer.id : supplier.id;
    const action = customerPayment ? recordCustomerPayment : recordSupplierPayment;
    const legacyScope: PaymentScope = { storeId: store.id, userId: owner.id, operation, targetId };
    const scopeA: TillBoundPaymentScope = { ...legacyScope, cashSessionId: tillA.id };
    const form = () => {
      const data = new FormData();
      data.set(customerPayment ? "customerId" : "supplierId", targetId);
      data.set("amount", "10.00");
      data.set("method", method);
      data.set("idempotencyKey", randomUUID());
      return data;
    };
    const makeSnapshot = async () => {
      const where = { storeId: store.id };
      const [customerBalance, supplierBalance, customerLedger, supplierLedger, movements, journals, audits, sessions, journalSums] = await Promise.all([
        prisma.customer.findUniqueOrThrow({ where: { id: customer.id }, select: { balance: true } }),
        prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id }, select: { balance: true } }),
        prisma.customerLedgerEntry.findMany({ where, orderBy: { id: "asc" } }),
        prisma.supplierLedgerEntry.findMany({ where, orderBy: { id: "asc" } }),
        prisma.cashMovement.findMany({ where, orderBy: { id: "asc" } }),
        prisma.journalEntry.findMany({ where, orderBy: { id: "asc" } }),
        prisma.auditEvent.findMany({ where, orderBy: { id: "asc" } }),
        prisma.cashSession.findMany({ where, orderBy: { id: "asc" }, select: { id: true, activityVersion: true } }),
        prisma.journalLine.aggregate({ where: { journalEntry: where }, _sum: { debit: true, credit: true } }),
      ]);
      return { customerBalance, supplierBalance, customerLedger, supplierLedger, movements, journals, audits, sessions, journalSums };
    };

    const committed = form();
    expect(await action(committed, scopeA)).toMatchObject({ status: "confirmed", scope: scopeA });
    const committedV1 = form();
    // POS/legacy direct callers still receive redirects and use the legacy
    // fingerprint. The old recoverable client's identical command can confirm it.
    await expect(action(committedV1)).rejects.toThrow(`NEXT_REDIRECT:/${customerPayment ? "customers" : "suppliers"}/${targetId}?payment=1`);
    expect(await action(committedV1, legacyScope)).toMatchObject({ status: "confirmed", scope: legacyScope });

    const beforeClose = await makeSnapshot();
    expect(beforeClose.movements).toHaveLength(2);
    expect(beforeClose.movements.every(m => m.cashSessionId === tillA.id)).toBe(true);
    expect(beforeClose.journals).toHaveLength(2);
    expect(beforeClose.audits).toHaveLength(2);
    expect(beforeClose.journalSums._sum.debit?.toFixed(2)).toBe("20.00");
    expect(beforeClose.journalSums._sum.credit?.toFixed(2)).toBe("20.00");

    await closeTill(tillA.id);
    const tillB = await startTill();
    const scopeB: TillBoundPaymentScope = { ...legacyScope, cashSessionId: tillB.id };
    const before = await makeSnapshot();
    // Previously committed v1/v2 receipts are recognized with the original
    // fingerprint even though the till has changed.
    expect(await action(committed, scopeA)).toMatchObject({ status: "confirmed", scope: scopeA });
    expect(await action(committedV1, legacyScope)).toMatchObject({ status: "confirmed", scope: legacyScope });
    expect(await action(committed, scopeB)).toMatchObject({ status: "unresolved", reason: "idempotency" });

    // A never-written old command cannot land in the new till. Unknown v1
    // till writes also require manual review because there is no original till.
    expect(await action(form(), scopeA)).toMatchObject({ status: "rejected", reason: "session-changed" });
    expect(await action(form(), legacyScope)).toMatchObject({ status: "unresolved", reason: "legacy-session" });
    expect(await action(form(), { ...legacyScope, cashSessionId: null })).toMatchObject({ status: "rejected", reason: "session-required" });
    expect(await action(form(), { ...legacyScope, cashSessionId: "" })).toMatchObject({ status: "unresolved", reason: "scope" });
    expect(await action(form(), { ...legacyScope, cashSessionId: randomUUID() })).toMatchObject({ status: "rejected", reason: "session-changed" });
    expect(await makeSnapshot()).toEqual(before);

    const next = form();
    const [one, two] = await Promise.all([action(next, scopeB), action(next, scopeB)]);
    expect(one).toMatchObject({ status: "confirmed", scope: scopeB });
    expect(two).toMatchObject({ status: "confirmed", scope: scopeB });
    const after = await makeSnapshot();
    expect(after.movements).toHaveLength(3);
    expect(after.movements.filter(m => m.cashSessionId === tillB.id)).toHaveLength(1);
    expect(after.journals).toHaveLength(3);
    expect(after.audits).toHaveLength(3);
    expect(after.customerBalance.balance.toFixed(2)).toBe(customerPayment ? "70.00" : "100.00");
    expect(after.supplierBalance.balance.toFixed(2)).toBe(customerPayment ? "100.00" : "70.00");
    expect(after.journalSums._sum.debit?.toFixed(2)).toBe("30.00");
    expect(after.journalSums._sum.credit?.toFixed(2)).toBe("30.00");
  });
}

it("PostgreSQL allows supplier bank/card payments when no cash session existed", async () => {
  const { store, owner, supplier } = await fixture();
  const scope: TillBoundPaymentScope = {
    storeId: store.id, userId: owner.id, operation: "SUPPLIER_PAYMENT",
    targetId: supplier.id, cashSessionId: null,
  };
  for (const method of ["BANK_TRANSFER", "DEBIT_CARD", "CREDIT_CARD"]) {
    const form = new FormData();
    form.set("supplierId", supplier.id);
    form.set("idempotencyKey", randomUUID());
    form.set("amount", "10.00");
    form.set("method", method);
    expect(await recordSupplierPayment(form, scope)).toMatchObject({ status: "confirmed", scope });
    expect(await recordSupplierPayment(form, scope)).toMatchObject({ status: "confirmed", scope });
  }
  expect(await prisma.cashMovement.count({ where: { storeId: store.id } })).toBe(0);
  expect(await prisma.supplierLedgerEntry.count({ where: { storeId: store.id, type: "PAYMENT" } })).toBe(3);
  expect((await prisma.supplier.findUniqueOrThrow({ where: { id: supplier.id } })).balance.toFixed(2)).toBe("70.00");
});

it("PostgreSQL serializes a real concurrent cash close and bound customer payment", async () => {
  const { store, owner, customer, startTill } = await fixture();
  const tillA = await startTill();
  const scope: TillBoundPaymentScope = {
    storeId: store.id, userId: owner.id, operation: "CUSTOMER_PAYMENT",
    targetId: customer.id, cashSessionId: tillA.id,
  };
  const payment = new FormData();
  payment.set("customerId", customer.id);
  payment.set("amount", "10.00");
  payment.set("method", "CASH");
  payment.set("idempotencyKey", randomUUID());
  const close = new FormData();
  close.set("sessionId", tillA.id);
  close.set("countedAmount", "100");
  close.set("differenceNote", "Concurrent isolated cash close fixture");
  const [receipt, closing] = await Promise.allSettled([
    recordCustomerPayment(payment, scope), closeCashSession(close),
  ]);
  expect(closing.status).toBe("rejected"); // Next redirect is thrown after successful commit.
  if (closing.status !== "rejected") throw new Error("Unexpected close result");
  expect(String(closing.reason)).toContain("NEXT_REDIRECT:/cash?closed=1");
  if (receipt.status !== "fulfilled") throw receipt.reason;
  const committed = receipt.value.status === "confirmed";
  if (!committed) expect(receipt.value).toMatchObject({ status: "rejected", reason: "session-changed" });
  const closed = await prisma.cashSession.findUniqueOrThrow({ where: { id: tillA.id } });
  expect(closed.closedAt).not.toBeNull();
  expect(closed.expectedAmount?.toFixed(2)).toBe(committed ? "110.00" : "100.00");
  expect(closed.difference?.toFixed(2)).toBe(committed ? "-10.00" : "0.00");
  const tillB = await startTill();
  expect(await recordCustomerPayment(payment, scope)).toEqual(receipt.value);
  const movements = await prisma.cashMovement.findMany({ where: { storeId: store.id, type: "CUSTOMER_PAYMENT" } });
  expect(movements.map(row => row.cashSessionId)).toEqual(committed ? [tillA.id] : []);
  expect(await prisma.cashMovement.count({ where: { storeId: store.id, cashSessionId: tillB.id } })).toBe(0);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).balance.toFixed(2)).toBe(committed ? "90.00" : "100.00");
  expect(await prisma.customerLedgerEntry.count({ where: { storeId: store.id, type: "PAYMENT" } })).toBe(committed ? 1 : 0);
  expect(await prisma.journalEntry.count({ where: { storeId: store.id, sourceType: "CUSTOMER_PAYMENT" } })).toBe(committed ? 1 : 0);
  expect(await prisma.auditEvent.count({ where: { storeId: store.id, action: "CUSTOMER_PAYMENT" } })).toBe(committed ? 1 : 0);
});
