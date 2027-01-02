"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { assertCommercialWrite, requireCommercialWrite } from "@/lib/saas/tenant-access";
import { lockStockValuation } from "@/lib/accounting/stock-lock";
import { prisma } from "@/lib/prisma";
import {
  bulkActivationProblem, normalizeBulkProductChange,
  type BulkProductChange, type BulkProductPreview, type BulkProductResult,
} from "@/lib/bulk-product-change";

const BATCH = 500;
function batches<T>(rows: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < rows.length; i += BATCH) result.push(rows.slice(i, i + BATCH));
  return result;
}

async function calculate(tx: Prisma.TransactionClient, storeId: string, actorId: string, input: BulkProductChange) {
  if (input.categoryId && !await tx.category.findFirst({ where: { id: input.categoryId, storeId }, select: { id: true } })) {
    throw new Error("INVALID_CATEGORY");
  }
  const rows = [];
  for (const ids of batches(input.ids)) {
    rows.push(...await tx.product.findMany({
      where: { id: { in: ids }, storeId },
      select: { id: true, name: true, active: true, categoryId: true, updatedAt: true,
        category: { select: { storeId: true } }, salePrice: true, purchasePrice: true, vatRate: true, minStock: true,
        inventory: { select: { storeId: true, averageCost: true } } },
      orderBy: { id: "asc" },
    }));
  }
  if (rows.length !== input.ids.length) throw new Error("INVALID_SELECTION");
  const candidates = rows.map(row => {
    const before = { active: row.active, categoryId: row.categoryId, salePrice: row.salePrice.toFixed(2),
      purchasePrice: row.purchasePrice.toFixed(2), vatRate: row.vatRate.toFixed(2), minStock: row.minStock.toFixed(3) };
    const after = { active: input.status === "keep" ? row.active : input.status === "active",
      categoryId: input.categoryId === undefined ? row.categoryId : input.categoryId,
      salePrice: input.salePrice ?? before.salePrice, purchasePrice: input.purchasePrice ?? before.purchasePrice,
      vatRate: input.vatRate ?? before.vatRate, minStock: input.minStock ?? before.minStock };
    const categoryValid = input.categoryId !== undefined || !row.categoryId || row.category?.storeId === storeId;
    const reason = !row.active && after.active ? bulkActivationProblem({ name: row.name, ...after, categoryValid }) : null;
    return { row, before, after, reason, changed: JSON.stringify(before) !== JSON.stringify(after) };
  });
  const changed = candidates.filter(x => x.changed && !x.reason);
  const blocked = candidates.filter(x => x.reason);
  const vatRates = new Map<string, number>();
  for (const item of changed) {
    if ((!item.before.active && item.after.active) || item.before.vatRate !== item.after.vatRate) {
      vatRates.set(item.after.vatRate, (vatRates.get(item.after.vatRate) ?? 0) + 1);
    }
  }
  const fingerprint = createHash("sha256").update(JSON.stringify([storeId, actorId, input,
    candidates.map(({ row, before, reason }) => [row.id, row.updatedAt, row.name, before, reason])])).digest("hex");
  const preview: BulkProductPreview = {
    fingerprint, selected: rows.length, changed: changed.length, blocked: blocked.length,
    unchanged: rows.length - changed.length - blocked.length,
    blockedExamples: blocked.slice(0, 12).map(x => ({ name: x.row.name, reason: x.reason! })),
    vatRates: [...vatRates].sort((a, b) => Number(a[0]) - Number(b[0])).map(([rate, count]) => ({ rate, count })),
    activating: changed.filter(x => !x.before.active && x.after.active).length,
    deactivating: changed.filter(x => x.before.active && !x.after.active).length,
    vatChanging: changed.filter(x => x.before.vatRate !== x.after.vatRate).length,
  };
  return { preview, changed };
}

function failure(error: unknown): BulkProductResult {
  const code = error instanceof Error ? error.message : "";
  if (code === "STALE_PREVIEW" || (error && typeof error === "object" && "code" in error && error.code === "P2034"))
    return { ok: false, message: "Ürünler değişti. Yeniden önizleyip onaylayın; hiçbir değişiklik kaydedilmedi." };
  if (code === "INVALID_SELECTION") return { ok: false, message: "Seçim geçersiz veya ürünler artık mevcut değil. Listeyi yenileyin. Bir işlemde en fazla 20.000 ürün seçilebilir." };
  if (code === "INVALID_CATEGORY") return { ok: false, message: "Seçilen kategori geçersiz." };
  if (code === "INVALID_NUMBER") return { ok: false, message: "Fiyat, KDV veya minimum stok değerini kontrol edin. Satış fiyatı sıfırdan büyük olmalıdır." };
  if (code === "NO_CHANGE") return { ok: false, message: "Değiştirmek istediğiniz en az bir alanı seçin." };
  if (code === "SAAS_READ_ONLY" || code === "SAAS_MODULE_UNAVAILABLE") return { ok: false, message: "Mevcut mağaza paketi bu işlemi yapmaya izin vermiyor." };
  if (code === "VAT_CONFIRMATION") return { ok: false, message: "Satışa açmadan veya KDV değiştirmeden önce KDV oranlarını onaylayın." };
  if (code === "PARTIAL_CONFIRMATION") return { ok: false, message: "Eksik ürünlerin değişmeden kalacağını onaylayın veya bilgilerini tamamlayın." };
  return { ok: false, message: "İşlem kaydedilemedi. Hiçbir toplu değişiklik uygulanmadı; tekrar deneyin." };
}

export async function previewBulkProductChange(raw: unknown): Promise<BulkProductResult> {
  const actor = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  await requireCommercialWrite(actor.storeId, "INVENTORY");
  try {
    const input = normalizeBulkProductChange(raw);
    const current = await prisma.$transaction(tx => calculate(tx, actor.storeId, actor.id, input),
      { isolationLevel: "RepeatableRead", timeout: 60_000 });
    return { ok: true, applied: false, preview: current.preview };
  } catch (error) { return failure(error); }
}

export async function applyBulkProductChange(raw: unknown, fingerprint: unknown, confirmVat: unknown, allowPartial: unknown): Promise<BulkProductResult> {
  const actor = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  await requireCommercialWrite(actor.storeId, "INVENTORY");
  let preview: BulkProductPreview;
  try {
    const input = normalizeBulkProductChange(raw);
    if (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error("STALE_PREVIEW");
    preview = await prisma.$transaction(async tx => {
      await lockStockValuation(tx, actor.storeId);
      await assertCommercialWrite(tx, actor.storeId, "INVENTORY");
      const authorized = await tx.user.findFirst({ where: { id: actor.id, storeId: actor.storeId,
        active: true, emailVerified: true, authVersion: actor.authVersion, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true } });
      if (!authorized) throw new Error("UNAUTHORIZED");
      const current = await calculate(tx, actor.storeId, actor.id, input);
      if (current.preview.fingerprint !== fingerprint) throw new Error("STALE_PREVIEW");
      if (current.preview.blocked && allowPartial !== true) throw new Error("PARTIAL_CONFIRMATION");
      if ((current.preview.activating || current.preview.vatChanging) && confirmVat !== true) throw new Error("VAT_CONFIRMATION");
      // Apply the explicitly chosen fields and compare each reviewed version
      // inside the same transaction. Inventory and historic sales are not touched.
      const patch: Prisma.ProductUpdateManyMutationInput = {
        ...(input.status !== "keep" ? { active: input.status === "active" } : {}),
        ...(input.salePrice !== undefined ? { salePrice: input.salePrice } : {}),
        ...(input.purchasePrice !== undefined ? { purchasePrice: input.purchasePrice } : {}),
        ...(input.vatRate !== undefined ? { vatRate: input.vatRate } : {}),
        ...(input.minStock !== undefined ? { minStock: input.minStock } : {}),
      };
      const data: Prisma.ProductUncheckedUpdateManyInput = { ...patch,
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}) };
      for (const batch of batches(current.changed)) {
        const updated = await tx.product.updateMany({ where: { storeId: actor.storeId,
          OR: batch.map(item => ({ id: item.row.id, updatedAt: item.row.updatedAt })) }, data });
        if (updated.count !== batch.length) throw new Error("STALE_PREVIEW");
        const audits = batch.flatMap(({ row, before, after }) => {
          const base = { storeId: actor.storeId, actorUserId: actor.id };
          const entries: Prisma.AuditEventCreateManyInput[] = [{ ...base, action: `PRODUCT_BULK:${row.id}`,
            details: JSON.stringify({ before, after, batchId: fingerprint, reason: "Ürün listesinden toplu düzenleme" }) }];
          if (before.salePrice !== after.salePrice || before.purchasePrice !== after.purchasePrice || before.vatRate !== after.vatRate) {
            entries.push({ ...base, action: `PRODUCT_PRICE:${row.id}`, details: JSON.stringify({
              previousPurchase: before.purchasePrice, nextPurchase: after.purchasePrice, previousSale: before.salePrice,
              nextSale: after.salePrice, previousVat: before.vatRate, nextVat: after.vatRate,
              averageCost: row.inventory?.storeId === actor.storeId ? row.inventory.averageCost?.toString() ?? null : null,
              batchId: fingerprint, reason: "Ürün listesinden toplu düzenleme" }) });
          }
          if (before.active !== after.active) entries.push({ ...base,
            action: `PRODUCT_${after.active ? "ACTIVATED" : "DEACTIVATED"}:${row.id}`,
            details: JSON.stringify({ previousActive: before.active, nextActive: after.active, salePrice: after.salePrice,
              vatRate: after.vatRate, vatConfirmed: after.active && confirmVat === true, batchId: fingerprint,
              reason: "Ürün listesinden toplu durum değişikliği" }) });
          return entries;
        });
        await tx.auditEvent.createMany({ data: audits });
      }
      return current.preview;
    }, { isolationLevel: "Serializable", timeout: 60_000 });
  } catch (error) { return failure(error); }
  try {
    revalidatePath("/products");
    revalidatePath("/products/labels");
    revalidatePath("/sales");
  } catch { /* The transaction is already committed; client refresh still reloads the list. */ }
  return { ok: true, applied: true, preview };
}
