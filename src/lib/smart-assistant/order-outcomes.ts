import "server-only";

import { prisma } from "@/lib/prisma";
import { readDraftPreview } from "./draft-preview";

export async function getAssistantOrderOutcomes(storeId: string, userId: string, scope: "own" | "store" = "own") {
  const events = await prisma.auditEvent.findMany({
    where: { storeId, ...(scope === "own" ? { actorUserId: userId } : {}), action: "SMART_ASSISTANT_DRAFT_CREATED" },
    select: { details: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 12,
  });
  const byOrder = new Map(events.flatMap(event => {
    try {
      const value = JSON.parse(event.details ?? "");
      const lines = readDraftPreview(JSON.stringify(value.proposed));
      return typeof value.orderId === "string" && lines.length ? [[value.orderId as string, lines] as const] : [];
    } catch {
      return [];
    }
  }));
  if (!byOrder.size) return [];
  const orders = await prisma.procurementOrder.findMany({
    where: { storeId, id: { in: [...byOrder.keys()] }, supplier: { storeId } },
    select: {
      id: true, reference: true, status: true, supplier: { select: { name: true } },
      lines: { select: { productId: true, quantity: true, received: true, unit: true, product: { select: { name: true } } } }, _count: { select: { receipts: true } },
    }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return orders.map(order => {
    const proposed = byOrder.get(order.id)!;
    return {
      ...order,
      proposed,
      edited: proposed.length !== order.lines.length || proposed.some(line =>
        !order.lines.some(orderLine => line.productId === orderLine.productId && orderLine.quantity.eq(line.quantity))),
      receivedLines: order.lines.filter(line => line.received.gt(0)).length,
    };
  });
}
