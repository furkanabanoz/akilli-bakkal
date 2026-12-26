"use server";

import { createHash } from "node:crypto";
import { postProductCreditSettlement } from "@/lib/product-credit/post-settlement";
import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { summarizeProductCreditAdjustments } from "@/lib/product-credit/adjustment-totals";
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
      const adjustment = summarizeProductCreditAdjustments(quote.items);
      return { ok: true as const, requiresDocument: adjustment.requiresDocument, increase: adjustment.increase.gross.toFixed(2), decrease: adjustment.decrease.gross.toFixed(2), total: quote.collectedAmount.toFixed(2), originalAmount: quote.originalAmount.toFixed(2), difference: quote.difference.toFixed(2), fingerprint: quote.quoteFingerprint,
        items: quote.items.map(i => ({ id: i.creditLineId, quantity: i.quantity.toFixed(3), unitPrice: i.unitPrice.toFixed(2), total: i.collectedAmount.toFixed(2) })) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  } catch {
    return { ok: false as const, error: "Güncel fiyat hesaplanamadı. Ürünleri ve kalan miktarları kontrol edin." };
  }
}

export async function settleCustomerProductCredit(customerId: string, selections: { id: string; quantity: string }[], total: string, fingerprint: string, method: "CASH" | "CARD", key: string) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  if (typeof customerId !== "string" || customerId.length > 128 || !Array.isArray(selections) || !selections.length || selections.length > 1000 || selections.some(s => !s || typeof s.id !== "string" || s.id.length > 128 || typeof s.quantity !== "string" || !/^\d{1,9}(?:\.\d{1,3})?$/.test(s.quantity)) || typeof total !== "string" || !/^\d{1,10}(?:\.\d{1,2})?$/.test(total) || typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint) || !["CASH","CARD"].includes(method) || typeof key !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key)) return { ok: false as const, error: "Geçersiz tahsilat isteği." };
  const requestFingerprint = createHash("sha256").update(JSON.stringify([customerId, user.id, method, total, fingerprint, selections.map(s => [s.id,s.quantity]).sort((a,b)=>a[0].localeCompare(b[0]))])).digest("hex");
  try {
    const settlement = await prisma.$transaction(tx => postProductCreditSettlement(tx, { storeId: user.storeId, customerId, actorUserId: user.id, method, idempotencyKey: key, requestFingerprint }, selections, total, fingerprint));
    revalidatePath("/customers");
    revalidatePath("/customers/" + encodeURIComponent(customerId));
    revalidatePath("/cash");
    return { ok: true as const, id: settlement.id };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error && error.message === "PRODUCT_CREDIT_PRICE_DIFFERENCE_REQUIRES_DOCUMENT" ? "Fiyat farkı belgesi gereklidir; tahsilat yapılmadı." : "Tahsilat doğrulanamadı. Hesabı yenileyin ve aynı işlem anahtarıyla tekrar deneyin." };
  }
}
