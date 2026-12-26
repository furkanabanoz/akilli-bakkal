import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prepareProductCreditSettlement } from "./settlement-plan";

type Plan = Awaited<ReturnType<typeof prepareProductCreditSettlement>>;

/** Internal persistence primitive. Caller must hold the customer lock and
 * post matching ledger, cash and journal entries in the same transaction.
 * Do not expose as a standalone action. */
export async function persistProductCreditSettlement(
  tx: Prisma.TransactionClient,
  scope: { storeId: string; customerId: string; actorUserId: string; idempotencyKey: string; requestFingerprint: string; method: "CASH" | "CARD" },
  plan: Plan,
) {
  const settlement = await tx.productCreditSettlement.create({
    data: { ...scope, originalAmount: plan.originalAmount, collectedAmount: plan.collectedAmount },
  });
  for (const item of plan.items) {
    const changed = await tx.productCreditLine.updateMany({
      where: {
        id: item.creditLineId, storeId: scope.storeId, customerId: scope.customerId,
        remainingQuantity: item.remainingQuantity.plus(item.quantity),
        remainingOriginalAmount: item.remainingOriginalAmount.plus(item.originalAmount),
      },
      data: { remainingQuantity: item.remainingQuantity, remainingOriginalAmount: item.remainingOriginalAmount },
    });
    if (changed.count !== 1) throw new Error("PRODUCT_CREDIT_CONCURRENT_CHANGE");
  }
  await tx.productCreditSettlementLine.createMany({
    data: plan.items.map(i => ({
      settlementId: settlement.id, creditLineId: i.creditLineId, quantity: i.quantity,
      unitPrice: i.unitPrice, originalAmount: i.originalAmount, collectedAmount: i.collectedAmount,
    })),
  });
  return settlement;
}
