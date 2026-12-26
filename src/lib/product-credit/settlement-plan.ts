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
  // Lock the selected catalog prices until the accounting transaction commits.
  if (!selections.length || selections.length > 1000) throw new Error("PRODUCT_CREDIT_INVALID_QUOTE");
  await tx.$queryRaw`
    SELECT p.id FROM "Product" p
    WHERE p."storeId" = ${storeId} AND EXISTS (
      SELECT 1 FROM "ProductCreditLine" l JOIN "SaleItem" i ON i.id = l."saleItemId"
      WHERE l."storeId" = ${storeId} AND l."customerId" = ${customerId}
        AND l.id IN (${Prisma.join(selections.map(s => s.id))}) AND i."productId" = p.id
    ) ORDER BY p.id FOR UPDATE
  `;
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
