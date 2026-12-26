import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { previewProductCreditSettlement } from "./settlement-preview";

/** Preparation only. No cash, ledger or quantity mutation is performed.
 * Must be called inside the same transaction as the eventual accounting post. */
export async function prepareProductCreditSettlement(
  tx: Prisma.TransactionClient,
  storeId: string,
  customerId: string,
  selections: readonly { id: string; quantity: string }[],
  expectedTotal: string,
  expectedFingerprint: string,
) {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(expectedTotal)) throw new Error("PRODUCT_CREDIT_INVALID_QUOTE");
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} AND "storeId" = ${storeId} FOR UPDATE`;
  const customer = await tx.customer.findFirst({
    where: { id: customerId, storeId, active: true },
    select: { balance: true, productCreditEnabled: true },
  });
  if (!customer?.productCreditEnabled) throw new Error("PRODUCT_CREDIT_DISABLED");
  const plan = await previewProductCreditSettlement(tx, storeId, customerId, selections);
  if (!/^[a-f0-9]{64}$/.test(expectedFingerprint) || plan.quoteFingerprint !== expectedFingerprint || !plan.collectedAmount.eq(new Prisma.Decimal(expectedTotal))) throw new Error("PRODUCT_CREDIT_PRICE_CHANGED");
  const reserved = await tx.productCreditLine.aggregate({
    where: { storeId, customerId, remainingQuantity: { gt: 0 } },
    _sum: { remainingOriginalAmount: true },
  });
  const principal = reserved._sum.remainingOriginalAmount ?? new Prisma.Decimal(0);
  if (customer.balance.lt(principal) || principal.lt(plan.originalAmount)) throw new Error("PRODUCT_CREDIT_RECONCILIATION_REQUIRED");
  return { ...plan, balanceBefore: customer.balance, balanceAfter: customer.balance.minus(plan.originalAmount) };
}
