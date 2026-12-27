import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { requireActiveAccounting } from "@/lib/accounting/status";
import { createJournalEntry } from "@/lib/accounting/journal";
import { createCashMovement } from "@/lib/cash";

const maximum = new Prisma.Decimal("9999999999.99");
const zero = new Prisma.Decimal(0);

/** Reverse a recorded same-price CASH settlement by appending an equal refund.
 * This never alters the original settlement, movement, journal, or sale.
 * Caller must use an interactive transaction. Actual drawer refund is attested
 * by an OWNER; CARD and price-adjusted settlements remain unsupported.
 */
export async function reverseCashProductCreditSettlement(tx: Prisma.TransactionClient, scope: {
  storeId: string; customerId: string; actorUserId: string; settlementId: string;
  idempotencyKey: string; requestFingerprint: string; reason: string; refundConfirmed: boolean;
}) {
  function fail(): never { throw new Error("PRODUCT_CREDIT_REVERSAL_RECONCILIATION_REQUIRED"); }
  const reason = scope.reason.trim();
  if (scope.refundConfirmed !== true || reason.length < 3 || reason.length > 200 || !/^[a-f0-9]{64}$/.test(scope.requestFingerprint) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(scope.idempotencyKey)) fail();
  // Keep the same store -> customer -> cash-session lock order as sales, settlements
  // and accounting. Without this, concurrent posting can deadlock against a
  // reversal holding a customer lock while waiting for the store-wide lock.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope.storeId}))`;
  const accounting = await requireActiveAccounting(tx, scope.storeId);
  const owner = await tx.user.findFirst({
    where: { id: scope.actorUserId, storeId: scope.storeId, active: true, role: "OWNER" },
    select: { id: true },
  });
  if (!owner) throw new Error("PRODUCT_CREDIT_REVERSAL_FORBIDDEN");
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${scope.customerId} AND "storeId" = ${scope.storeId} FOR UPDATE`;
  const repeated = await tx.customerLedgerEntry.findUnique({
    where: { storeId_idempotencyKey: { storeId: scope.storeId, idempotencyKey: scope.idempotencyKey } },
  });
  if (repeated) {
    if (repeated.productCreditReversalOfId !== scope.settlementId || repeated.customerId !== scope.customerId ||
      repeated.userId !== scope.actorUserId || repeated.requestFingerprint !== scope.requestFingerprint) {
      throw new Error("PRODUCT_CREDIT_IDEMPOTENCY_CONFLICT");
    }
    return repeated;
  }
  const settlement = await tx.productCreditSettlement.findFirst({
    where: { id: scope.settlementId, storeId: scope.storeId, customerId: scope.customerId },
    include: { lines: true, ledgerEntries: { include: { cashMovement: true } }, reversalLedgerEntries: { select: { id: true } } },
  });
  if (!settlement) throw new Error("PRODUCT_CREDIT_REVERSAL_NOT_FOUND");
  if (settlement.reversalLedgerEntries.length) throw new Error("PRODUCT_CREDIT_REVERSAL_ALREADY_POSTED");
  if (settlement.method !== "CASH" || settlement.adjustmentDocumentReference !== null ||
      !settlement.originalAmount.gt(0) || !settlement.originalAmount.eq(settlement.collectedAmount) ||
      !settlement.lines.length || settlement.lines.some(item => !item.originalAmount.eq(item.collectedAmount))) {
    throw new Error("PRODUCT_CREDIT_REVERSAL_UNSUPPORTED");
  }
  const original = settlement.ledgerEntries[0];
  const movement = original?.cashMovement;
  if (settlement.ledgerEntries.length !== 1 || !original || original.storeId !== scope.storeId ||
      original.customerId !== scope.customerId || original.type !== "PAYMENT" || original.method !== "CASH" ||
      !original.amount.eq(settlement.originalAmount.negated()) || original.saleId || original.saleReturnId ||
      !movement || movement.storeId !== scope.storeId || movement.type !== "CUSTOMER_PAYMENT" ||
      movement.method !== "CASH" || !movement.amount.eq(settlement.collectedAmount)) fail();
  const journal = await tx.journalEntry.findUnique({
    where: { storeId_idempotencyKey: { storeId: scope.storeId, idempotencyKey: "CUSTOMER_PAYMENT:" + original.id } },
    include: { lines: { include: { account: true } } },
  });
  if (!journal || journal.status !== "POSTED" || journal.sourceType !== "CUSTOMER_PAYMENT" || journal.sourceId !== original.id ||
      journal.lines.length !== 2 || journal.lines.some(line => line.account.storeId !== scope.storeId) ||
      !journal.lines.some(line => line.account.code === "100" && line.debit.eq(settlement.collectedAmount) && line.credit.isZero()) ||
      !journal.lines.some(line => line.account.code === "120" && line.credit.eq(settlement.originalAmount) && line.debit.isZero())) fail();
  if (accounting.accountingClosedBefore && journal.entryDate < accounting.accountingClosedBefore) {
    throw new Error("PRODUCT_CREDIT_REVERSAL_PERIOD_CLOSED");
  }

  const customer = await tx.customer.findFirst({
    where: { id: scope.customerId, storeId: scope.storeId, active: true, productCreditEnabled: true },
    select: { balance: true },
  });
  const principal = await tx.productCreditLine.aggregate({
    where: { storeId: scope.storeId, customerId: scope.customerId, remainingQuantity: { gt: 0 } },
    _sum: { remainingOriginalAmount: true },
  });
  if (!customer || customer.balance.lt(principal._sum.remainingOriginalAmount ?? zero)) fail();
  const balanceAfter = customer.balance.plus(settlement.originalAmount);
  if (balanceAfter.gt(maximum) || !settlement.lines.reduce((sum, item) => sum.plus(item.originalAmount), zero).eq(settlement.originalAmount)) fail();

  // A real cash refund must be fundable in the currently open drawer and match
  // active accounting's cash control. The original session is immutable.
  const sessions = await tx.$queryRaw<{ id: string; openingAmount: Prisma.Decimal }[]>`
    SELECT id, "openingAmount" FROM "CashSession"
    WHERE "storeId" = ${scope.storeId} AND "closedAt" IS NULL FOR UPDATE
  `;
  const session = sessions.length === 1 ? sessions[0] : undefined;
  if (!session) throw new Error("CASH_SESSION_REQUIRED");
  const cash = await tx.cashMovement.aggregate({
    where: { storeId: scope.storeId, cashSessionId: session.id, method: "CASH" }, _sum: { amount: true },
  });
  const expectedCash = session.openingAmount.plus(cash._sum.amount ?? zero);
  const cashJournal = await tx.journalLine.aggregate({
    where: { account: { storeId: scope.storeId, code: "100" }, journalEntry: { storeId: scope.storeId, status: "POSTED" } },
    _sum: { debit: true, credit: true },
  });
  if (!expectedCash.eq((cashJournal._sum.debit ?? zero).minus(cashJournal._sum.credit ?? zero)) ||
      expectedCash.lt(settlement.collectedAmount)) throw new Error("PRODUCT_CREDIT_REVERSAL_CASH_INSUFFICIENT");

  for (const item of settlement.lines) {
    const line = await tx.productCreditLine.findFirst({
      where: { id: item.creditLineId, storeId: scope.storeId, customerId: scope.customerId },
      include: {
        saleItem: { include: { sale: { select: { storeId: true, customerId: true, paymentMethod: true, status: true } }, returns: true } },
        settlementLines: {
          where: { settlement: { reversalLedgerEntries: { none: {} } } },
          include: { settlement: { select: { id: true, storeId: true, customerId: true, createdAt: true } } },
        },
      },
    });
    if (!line || line.saleItem.sale.storeId !== scope.storeId || line.saleItem.sale.customerId !== scope.customerId ||
      line.saleItem.sale.paymentMethod !== "CREDIT" || !["COMPLETED", "PARTIALLY_RETURNED"].includes(line.saleItem.sale.status) ||
      !line.originalAmount.eq(line.saleItem.lineTotal) || !line.originalQuantity.eq(line.saleItem.quantity) ||
      !item.quantity.gt(0) || !item.originalAmount.gt(0)) fail();
    // Restore only the latest effective settlement on each affected line.
    if (!line.settlementLines.some(history => history.id === item.id) ||
      line.settlementLines.some(history => history.settlement.storeId !== scope.storeId ||
        history.settlement.customerId !== scope.customerId || (history.settlement.id !== settlement.id &&
          history.settlement.createdAt >= settlement.createdAt))) fail();
    const returnedQty = line.saleItem.returns.reduce((sum, value) => sum.plus(value.quantity), zero);
    const returnedAmount = line.saleItem.returns.reduce((sum, value) => sum.plus(value.lineTotal), zero);
    const paidQty = line.settlementLines.reduce((sum, value) => sum.plus(value.quantity), zero);
    const paidAmount = line.settlementLines.reduce((sum, value) => sum.plus(value.originalAmount), zero);
    if (!line.remainingQuantity.eq(line.originalQuantity.minus(returnedQty).minus(paidQty)) ||
      !line.remainingOriginalAmount.eq(line.originalAmount.minus(returnedAmount).minus(paidAmount))) fail();
    const remainingQuantity = line.remainingQuantity.plus(item.quantity);
    const remainingOriginalAmount = line.remainingOriginalAmount.plus(item.originalAmount);
    if (remainingQuantity.gt(line.originalQuantity.minus(returnedQty)) ||
      remainingOriginalAmount.gt(line.originalAmount.minus(returnedAmount))) fail();
    const updated = await tx.productCreditLine.updateMany({
      where: { id: line.id, storeId: scope.storeId, customerId: scope.customerId, remainingQuantity: line.remainingQuantity, remainingOriginalAmount: line.remainingOriginalAmount },
      data: { remainingQuantity, remainingOriginalAmount },
    });
    if (updated.count !== 1) fail();
  }

  const updated = await tx.customer.updateMany({
    where: { id: scope.customerId, storeId: scope.storeId, active: true, balance: customer.balance },
    data: { balance: balanceAfter },
  });
  if (updated.count !== 1) fail();
  const entry = await tx.customerLedgerEntry.create({
    data: {
      storeId: scope.storeId, customerId: scope.customerId, userId: scope.actorUserId,
      type: "PAYMENT", method: "CASH", amount: settlement.originalAmount, balanceAfter,
      productCreditReversalOfId: settlement.id, idempotencyKey: scope.idempotencyKey,
      requestFingerprint: scope.requestFingerprint, note: "Ürün tahsilatı tersleme · " + reason,
    },
  });
  await createCashMovement(tx, {
    storeId: scope.storeId, userId: scope.actorUserId, type: "CUSTOMER_PAYMENT", method: "CASH",
    amount: settlement.collectedAmount.negated(), customerLedgerEntryId: entry.id, note: entry.note,
  });
  await createJournalEntry(tx, {
    storeId: scope.storeId, userId: scope.actorUserId, description: "Ürün veresiye nakit tahsilatı tersleme",
    sourceType: "CUSTOMER_PAYMENT", sourceId: entry.id, reference: settlement.id,
    idempotencyKey: "CUSTOMER_PAYMENT:" + entry.id,
    lines: [{ accountCode: "120", debit: settlement.originalAmount }, { accountCode: "100", credit: settlement.collectedAmount }],
  });
  await tx.auditEvent.create({ data: {
    storeId: scope.storeId, actorUserId: scope.actorUserId, action: "PRODUCT_CREDIT_SETTLEMENT_REVERSED",
    details: JSON.stringify({ settlementId: settlement.id, reversalLedgerEntryId: entry.id, originalLedgerEntryId: original.id, reason }),
  } });
  return entry;
}
