import "server-only";
import { Prisma } from "@/generated/prisma/client";

/** Caller must hold the customer row lock in the sale transaction. */
export async function registerProductCreditSale(tx: Prisma.TransactionClient, storeId: string, customerId: string, saleId: string) {
  const sale = await tx.sale.findFirst({
    where: { id: saleId, storeId, customerId, paymentMethod: "CREDIT", status: "COMPLETED" },
    select: { total: true, items: { select: { id: true, quantity: true, lineTotal: true, product: { select: { storeId: true } } } } },
  });
  if (!sale || !sale.items.length || !sale.total.gt(0) ||
    sale.items.some(i => i.product.storeId !== storeId || !i.quantity.gt(0) || i.lineTotal.lt(0)) ||
    !sale.items.reduce((sum, i) => sum.plus(i.lineTotal), new Prisma.Decimal(0)).eq(sale.total)) {
    throw new Error("PRODUCT_CREDIT_INVALID_SALE");
  }
  await tx.productCreditLine.createMany({
    data: sale.items.map(i => ({
      storeId, customerId, saleItemId: i.id,
      originalQuantity: i.quantity, remainingQuantity: i.quantity,
      originalAmount: i.lineTotal, remainingOriginalAmount: i.lineTotal,
    })),
  });
}
