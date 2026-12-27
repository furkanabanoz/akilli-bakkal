import "server-only";
import { Prisma } from "@/generated/prisma/client";

type CreditReturnItem = {
  saleItemId: string;
  quantity: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
};
type CreditReturnSale = {
  id: string;
  customerId: string | null;
  paymentMethod: string;
  items: readonly { id: string; quantity: Prisma.Decimal; lineTotal: Prisma.Decimal }[];
  returns: readonly { items: readonly CreditReturnItem[] }[];
};

/**
 * Use the existing sale-return amount, not today's catalog price. Caller must
 * hold the accounting/store lock and run with stock, ledger and journal
 * writes in one transaction. A line with effective settlement history requires separate
 * reviewed refund/reversal handling; never infer a cash refund from a return.
 */
export async function reduceUnpaidProductCreditForReturn(
  tx: Prisma.TransactionClient,
  storeId: string,
  sale: CreditReturnSale,
  items: readonly CreditReturnItem[],
  creditAmount: Prisma.Decimal,
) {
  const fail = () => { throw new Error("PRODUCT_CREDIT_RETURN_REQUIRES_RECONCILIATION"); };
  const lines = await tx.productCreditLine.findMany({
    where: { saleItem: { saleId: sale.id } },
    include: { _count: { select: { settlementLines: { where: { settlement: { reversalLedgerEntries: { none: {} } } } } } } },
  });
  if (!lines.length) return;
  const customerId = sale.customerId;
  if (!customerId || sale.paymentMethod !== "CREDIT" || lines.length !== sale.items.length ||
      !creditAmount.eq(items.reduce((sum, item) => sum.plus(item.lineTotal), new Prisma.Decimal(0)))) {
    throw new Error("PRODUCT_CREDIT_RETURN_REQUIRES_RECONCILIATION");
  }
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} AND "storeId" = ${storeId} FOR UPDATE`;
  const customer = await tx.customer.findFirst({ where: { id: customerId, storeId }, select: { balance: true } });
  const principal = await tx.productCreditLine.aggregate({
    where: { customerId, storeId, remainingQuantity: { gt: 0 } },
    _sum: { remainingOriginalAmount: true },
  });
  if (!customer || customer.balance.lt(principal._sum.remainingOriginalAmount ?? 0)) fail();
  const bySaleItem = new Map(lines.map(line => [line.saleItemId, line]));
  for (const sold of sale.items) {
    const line = bySaleItem.get(sold.id);
    if (!line || line.storeId !== storeId || line.customerId !== customerId ||
        !line.originalQuantity.eq(sold.quantity) || !line.originalAmount.eq(sold.lineTotal)) fail();
  }
  const previous = sale.returns.flatMap(entry => entry.items);
  for (const item of items) {
    const line = bySaleItem.get(item.saleItemId);
    if (!line || line._count.settlementLines > 0) {
      throw new Error("PRODUCT_CREDIT_RETURN_REQUIRES_RECONCILIATION");
    }
    const previousItems = previous.filter(entry => entry.saleItemId === item.saleItemId);
    const returnedQty = previousItems.reduce((sum, entry) => sum.plus(entry.quantity), new Prisma.Decimal(0));
    const returnedAmount = previousItems.reduce((sum, entry) => sum.plus(entry.lineTotal), new Prisma.Decimal(0));
    if (!line.remainingQuantity.eq(line.originalQuantity.minus(returnedQty)) ||
        !line.remainingOriginalAmount.eq(line.originalAmount.minus(returnedAmount)) ||
        !item.quantity.gt(0) || item.quantity.gt(line.remainingQuantity) ||
        !item.lineTotal.gt(0) || item.lineTotal.gt(line.remainingOriginalAmount)) fail();
    const remainingQuantity = line.remainingQuantity.minus(item.quantity);
    const remainingOriginalAmount = line.remainingOriginalAmount.minus(item.lineTotal);
    if (remainingQuantity.isZero() !== remainingOriginalAmount.isZero()) fail();
    const updated = await tx.productCreditLine.updateMany({
      where: {
        id: line.id, storeId, customerId, remainingQuantity: line.remainingQuantity,
        remainingOriginalAmount: line.remainingOriginalAmount,
      },
      data: { remainingQuantity, remainingOriginalAmount },
    });
    if (updated.count !== 1) fail();
  }
}
