"use server";

import { Prisma } from "@/generated/prisma/client";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { previewProductCreditSettlement } from "@/lib/product-credit/settlement-preview";

export async function previewCustomerProductCredit(customerId: string, selections: { id: string; quantity: string }[]) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  if (typeof customerId !== "string" || customerId.length > 128 || !Array.isArray(selections) || selections.length > 1000 || selections.some(s => !s || typeof s.id !== "string" || s.id.length > 128 || typeof s.quantity !== "string" || s.quantity.length > 13)) {
    return { ok: false as const, error: "Geçersiz ürün seçimi." };
  }
  try {
    return await prisma.$transaction(async tx => {
      const customer = await tx.customer.findFirst({ where: { id: customerId, storeId: user.storeId, active: true, productCreditEnabled: true }, select: { id: true } });
      if (!customer) return { ok: false as const, error: "Ürün veresiye hesabı bulunamadı." };
      const quote = await previewProductCreditSettlement(tx, user.storeId, customerId, selections);
      return { ok: true as const, total: quote.collectedAmount.toFixed(2), originalAmount: quote.originalAmount.toFixed(2), difference: quote.difference.toFixed(2), fingerprint: quote.quoteFingerprint,
        items: quote.items.map(i => ({ id: i.creditLineId, quantity: i.quantity.toFixed(3), unitPrice: i.unitPrice.toFixed(2), total: i.collectedAmount.toFixed(2) })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  } catch {
    return { ok: false as const, error: "Güncel fiyat hesaplanamadı. Ürünleri ve kalan miktarları kontrol edin." };
  }
}
