import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { requireOperationalAccounting } from "@/lib/accounting/status";
import { ensureDefaultAccountsInTransaction } from "@/lib/accounting/accounts";
import { createJournalEntry } from "@/lib/accounting/journal";
import { createCashMovement } from "@/lib/cash";
import { prepareProductCreditSettlement } from "./settlement-plan";
import { persistProductCreditSettlement } from "./persist-settlement";

export async function postProductCreditSettlement(tx: Prisma.TransactionClient, scope: {
  storeId: string; customerId: string; actorUserId: string; idempotencyKey: string; requestFingerprint: string; method: "CASH" | "CARD";
}, selections: readonly { id: string; quantity: string }[], expectedTotal: string, expectedFingerprint: string) {
  await requireOperationalAccounting(tx, scope.storeId);
  // Match the store-wide accounting/stock lock order before customer and catalog locks.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope.storeId}))`;
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${scope.customerId} AND "storeId" = ${scope.storeId} FOR UPDATE`;
  const existing = await tx.productCreditSettlement.findUnique({ where: { storeId_idempotencyKey: { storeId: scope.storeId, idempotencyKey: scope.idempotencyKey } } });
  if (existing) {
    if (existing.customerId !== scope.customerId || existing.actorUserId !== scope.actorUserId || existing.requestFingerprint !== scope.requestFingerprint) throw new Error("PRODUCT_CREDIT_IDEMPOTENCY_CONFLICT");
    return existing;
  }
  const plan = await prepareProductCreditSettlement(tx, scope.storeId, scope.customerId, selections, expectedTotal, expectedFingerprint);
  // Price differences require a documented tax/accounting policy before posting.
  if (plan.items.some(i => !i.collectedAmount.eq(i.originalAmount))) throw new Error("PRODUCT_CREDIT_PRICE_DIFFERENCE_REQUIRES_DOCUMENT");
  const settlement = await persistProductCreditSettlement(tx, scope, plan);
  const updated = await tx.customer.updateMany({
    where: { id: scope.customerId, storeId: scope.storeId, balance: plan.balanceBefore },
    data: { balance: plan.balanceAfter },
  });
  if (updated.count !== 1) throw new Error("PRODUCT_CREDIT_CONCURRENT_CHANGE");
  const entry = await tx.customerLedgerEntry.create({ data: {
    storeId: scope.storeId, customerId: scope.customerId, userId: scope.actorUserId,
    productCreditSettlementId: settlement.id,
    type: "PAYMENT", amount: plan.originalAmount.negated(), balanceAfter: plan.balanceAfter,
    method: scope.method, note: "Ürün veresiye tahsilatı " + settlement.id,
  } });
  await createCashMovement(tx, { storeId: scope.storeId, userId: scope.actorUserId, type: "CUSTOMER_PAYMENT", method: scope.method, amount: plan.collectedAmount, customerLedgerEntryId: entry.id });
  await ensureDefaultAccountsInTransaction(tx, scope.storeId);
  await createJournalEntry(tx, {
    storeId: scope.storeId, userId: scope.actorUserId, description: "Ürün veresiye tahsilatı",
    sourceType: "CUSTOMER_PAYMENT", sourceId: entry.id, reference: scope.customerId,
    idempotencyKey: "CUSTOMER_PAYMENT:" + entry.id,
    lines: [{ accountCode: scope.method === "CASH" ? "100" : "108", debit: plan.collectedAmount }, { accountCode: "120", credit: plan.originalAmount }],
  });
  await tx.auditEvent.create({ data: { storeId: scope.storeId, actorUserId: scope.actorUserId, action: "PRODUCT_CREDIT_SETTLEMENT", details: JSON.stringify({ settlementId: settlement.id, ledgerEntryId: entry.id, customerId: scope.customerId }) } });
  return settlement;
}
