import { assertCommercialQuota } from "@/lib/saas/tenant-access";
import { createHash } from "node:crypto";
import { requireOperationalAccounting } from "@/lib/accounting/status";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";

export type ProductImportOptions = {
  categoryId?: string;
  onlyNew?: boolean;
  allowIncomplete?: boolean;
};

export async function runProductImport(
  storeId: string,
  actorUserId: string,
  rows: string[][],
  expected?: string,
  options?: ProductImportOptions,
  expectedAuthVersion?: number,
) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100 || rows.some(row =>
    !Array.isArray(row) || row.length !== 4 || row.some(cell => typeof cell !== "string" || cell.length > 200)))
    throw new Error("INVALID_IMPORT");
  const categoryId = options?.categoryId?.trim() || null;
  const onlyNew = options?.onlyNew === true;
  const allowIncomplete = options?.allowIncomplete === true;

  if (allowIncomplete && !onlyNew) {
    throw new Error("INCOMPLETE_IMPORT_REQUIRES_ONLY_NEW");
  }

  const input = rows.map(row => {
    const [barcode, name, price, tax] = row.map(cell => cell.trim());
    const incomplete = allowIncomplete && (
      price === "" || tax === "" || /^0+(?:[.,]0{1,2})?$/.test(price)
    );

    return {
      barcode,
      name,
      salePrice: price.replace(",", "."),
      vatRate: tax.replace(",", "."),
      incomplete,
    };
  });
  const result = await prisma.$transaction(async tx => {
    const actor = await tx.user.findFirst({
      where: {
        id: actorUserId,
        storeId,
        active: true,
        emailVerified: true,
        ...(expectedAuthVersion !== undefined
          ? { authVersion: expectedAuthVersion }
          : {}),
        role: { in: ["OWNER", "MANAGER"] },
      },
      select: { id: true },
    });

    if (!actor) {
      throw new Error("PRODUCT_IMPORT_UNAUTHORIZED");
    }

    const store = await requireOperationalAccounting(tx, storeId);

    if (categoryId) {
      const category = await tx.category.findFirst({
        where: { id: categoryId, storeId },
        select: { id: true },
      });
      if (!category) throw new Error("INVALID_CATEGORY");
    }
    const codes = await tx.productBarcode.findMany({
      where: { storeId, barcode: { in: input.map(r => r.barcode) } },
      select: { barcode: true, package: { select: { id: true } }, product: {
        select: { id: true, storeId: true, active: true, name: true, salePrice: true, vatRate: true, updatedAt: true } } },
    });
    const matches = input.map(row => codes.find(c => c.barcode === row.barcode));
    const preview = input.map((row,i) => {
      const code = matches[i], product = code?.product;
      const error = !/^\d{3,30}$/.test(row.barcode) || row.name.length < 2 || row.name.length > 150
        || (!(allowIncomplete && row.salePrice === "") &&
          (!/^\d{1,10}(\.\d{1,2})?$/.test(row.salePrice) ||
          (!allowIncomplete && Number(row.salePrice) <= 0)))
        || (!(allowIncomplete && row.vatRate === "") &&
          (!/^\d{1,3}(\.\d{1,2})?$/.test(row.vatRate) ||
          Number(row.vatRate) > 100)) ? "Geçersiz bilgi"
        : code?.package || (product && (!product.active || product.storeId !== storeId)) ? "Kullanılamayan barkod"
        : input.some((other,j) => i !== j && (other.barcode === row.barcode ||
          (product && matches[j]?.product.id === product.id))) ? "Mükerrer ürün" : "";
      return { ...row, error, skipped: onlyNew && !!code, previous: product && product.storeId === storeId
        ? product.name + " · " + product.salePrice.toFixed(2) + " TL · %" + product.vatRate.toString() : "" };
    });
    const token = createHash("sha256").update(JSON.stringify([storeId, actorUserId, expectedAuthVersion, categoryId, onlyNew, allowIncomplete, preview,
      matches.map(c => [c?.product.id, c?.product.updatedAt])])).digest("hex");
    if (!expected || expected !== token || preview.some(p => p.error && !p.skipped))
      return { preview, token, saved: false };
    await assertCommercialQuota(tx, storeId, "PRODUCT", matches.filter(match => !match).length);
    for (const [i, row] of input.entries()) {
      const { barcode, incomplete, ...values } = row;
      const data = {
        ...values,
        salePrice: values.salePrice || "0",
        vatRate: values.vatRate || "0",
      };
      const old = matches[i]?.product;
      if (onlyNew && matches[i]) continue;
      if (old) {
        const change = await tx.product.updateMany({ where: { storeId, id: old.id, updatedAt: old.updatedAt, active: true }, data });
        if (change.count !== 1) throw new Error("STALE_IMPORT");
        await tx.auditEvent.create({ data: { storeId, actorUserId, action: "PRODUCT_PRICE:" + old.id,
          details: JSON.stringify({ previousSale: old.salePrice.toFixed(2), nextSale: new Prisma.Decimal(data.salePrice).toFixed(2),
            previousName: old.name, previousVat: old.vatRate, ...data, reason: "Toplu ürün aktarımı" }) } });
      } else {
        const valued = store.accountingStatus === "ACTIVE" ? 0 : null;
        await tx.product.create({ data: { storeId, categoryId, ...data, active: !incomplete, barcodes: { create: { storeId, barcode } },
          inventory: { create: { storeId, quantity: 0, averageCost: valued, inventoryValue: valued } } } });
      }
    }
    await tx.auditEvent.create({ data: { storeId, actorUserId, action: "PRODUCT_IMPORT",
      details: JSON.stringify({ token, count: preview.filter(p => !p.skipped).length, barcodes: preview.filter(p => !p.skipped).map(r => r.barcode), categoryId, onlyNew, allowIncomplete,
        inactiveCount: preview.filter(p => p.incomplete && !p.skipped).length }) } });
    return { preview, token, saved: true };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
  return result;
}
