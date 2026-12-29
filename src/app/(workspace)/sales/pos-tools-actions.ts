"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { recordCustomerPayment } from "../customers/actions";

export async function savePosFavorites(productIds: string[]) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/sales");
  await requireCommercialWrite(user.storeId, "POS");
  if (!Array.isArray(productIds) || productIds.length > 100 ||
    productIds.some((id) => typeof id !== "string" || id.length > 200) || new Set(productIds).size !== productIds.length) {
    return { success: false, error: "En fazla 100 farklı favori ürün seçin." };
  }
  if (await prisma.product.count({ where: { id: { in: productIds }, storeId: user.storeId, active: true } }) !== productIds.length) {
    return { success: false, error: "Ürünler bu mağazaya ait ve aktif olmalı." };
  }
  try {
    await prisma.posFavoriteSet.upsert({ where: { storeId: user.storeId },
      create: { storeId: user.storeId, productIds }, update: { productIds } });
    revalidatePath("/sales");
    return { success: true };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2021") {
      return { success: false, error: "Favori kaydı için hazırlanan veritabanı migration'ı henüz uygulanmamış." };
    }
    throw error;
  }
}

export async function collectPosCustomerPayment(form: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/sales");
  const id = form.get("customerId");
  if (typeof id !== "string" || !id || id.length > 200) return { success: false, error: "Müşteri seçin." };
  try {
    await recordCustomerPayment(form);
  } catch (error) {
    if (!isRedirectError(error)) throw error;
    const location = getURLFromRedirectError(error);
    const url = new URL(location ?? "/", "http://pos.internal");
    if (url.pathname === `/customers/${id}` && url.searchParams.get("payment") === "1") {
      const customer = await prisma.customer.findFirst({ where: { id, storeId: user.storeId }, select: { balance: true } });
      return { success: true, balance: customer?.balance.toFixed(2) };
    }
    if ((url.pathname === `/customers/${id}` || url.pathname === "/cash") && url.searchParams.has("error")) {
      const code = url.searchParams.get("error");
      return { success: false, error: code === "session-required" ? "Önce nakit kasa oturumu açın."
        : code === "balance" ? "Tutar mevcut borcu aşıyor veya müşteri bulunamadı."
        : code === "idempotency" ? "İşlem anahtarı uyuşmuyor; önceki tahsilatı inceleyin."
        : "Tahsilat doğrulanamadı. Tutarı ve muhasebe/kasa durumunu kontrol edin." };
    }
    throw error;
  }
  return { success: false, error: "Tahsilat sonucu alınamadı." };
}
