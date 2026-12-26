import { Prisma } from "@/generated/prisma/client";

export async function lockProcurementOrder(tx: Prisma.TransactionClient, storeId: string, orderId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "ProcurementOrder" WHERE id = ${orderId} AND "storeId" = ${storeId} FOR UPDATE
  `;
  if (!rows.length) throw new Error("INVALID_PROCUREMENT_ORDER");
}

export async function applyProcurementReceipt(
  tx: Prisma.TransactionClient,
  storeId: string,
  orderId: string,
  supplierId: string,
  items: { product: { id: string; unit: string }; quantity: Prisma.Decimal }[],
) {
  const order = await tx.procurementOrder.findFirst({
    where: { id: orderId, storeId }, include: { lines: true },
  });
  if (!order || order.supplierId !== supplierId || !["APPROVED", "PARTIAL"].includes(order.status)) {
    throw new Error("INVALID_PROCUREMENT_ORDER");
  }
  const delivered = new Map(items.map(item => [item.product.id, item]));
  for (const item of items) {
    const line = order.lines.find(candidate => candidate.productId === item.product.id);
    if (!line || line.unit !== item.product.unit || item.quantity.gt(line.quantity.minus(line.received))) {
      throw new Error("PROCUREMENT_QUANTITY_CONFLICT");
    }
    await tx.procurementOrderLine.update({
      where: { orderId_productId: { orderId, productId: line.productId } },
      data: { received: { increment: item.quantity } },
    });
  }
  const complete = order.lines.every(line => line.received.plus(delivered.get(line.productId)?.quantity ?? 0).eq(line.quantity));
  await tx.procurementOrder.update({ where: { id: orderId }, data: { status: complete ? "RECEIVED" : "PARTIAL" } });
}
