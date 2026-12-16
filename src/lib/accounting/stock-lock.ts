import "server-only";

import type { Prisma } from "@/generated/prisma/client";

export async function lockStockValuation(
  tx: Prisma.TransactionClient,
  storeId: string,
): Promise<void> {
  if (!storeId.trim()) {
    throw new Error("INVALID_STORE");
  }

  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtext(${storeId}))
  `;
}
