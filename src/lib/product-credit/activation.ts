import "server-only";
import { Prisma } from "@/generated/prisma/client";

export async function checkProductCreditActivation(tx: Prisma.TransactionClient, storeId: string, customerId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${storeId}))`;
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} AND "storeId" = ${storeId} FOR UPDATE`;
  const customer = await tx.customer.findFirst({ where: { id: customerId, storeId, active: true }, select: { balance: true, productCreditEnabled: true } });
  if (!customer) return { eligible: false as const, reason: "CUSTOMER_NOT_FOUND" };
  if (customer.productCreditEnabled) return { eligible: false as const, reason: "ALREADY_ENABLED" };
  if (!customer.balance.isZero()) return { eligible: false as const, reason: "EXISTING_MONETARY_BALANCE" };
  const open = await tx.productCreditLine.count({ where: { storeId, customerId, remainingQuantity: { gt: 0 } } });
  if (open) return { eligible: false as const, reason: "OPEN_PRODUCT_CREDIT" };
  return { eligible: true as const };
}
