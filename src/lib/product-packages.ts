import type { PrismaClient } from "@/generated/prisma/client";
import { packageFactor } from "@/lib/packaging";

type Actor = { storeId: string; userId: string };

export async function createProductPackage(db: PrismaClient, actor: Actor, input: { productId: string; name: string; factor: string; barcode: string }) {
  const name = input.name.trim(), barcode = input.barcode.trim();
  if (name.length < 2 || name.length > 60 || (barcode && (barcode.length < 3 || barcode.length > 100 || /[\s\u0000-\u001f]/.test(barcode)))) throw new Error("PACKAGE_INVALID_INPUT");
  return db.$transaction(async tx => {
    const user = await tx.user.findFirst({ where: { id: actor.userId, storeId: actor.storeId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true } });
    if (!user) throw new Error("PACKAGE_FORBIDDEN");
    await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${input.productId} AND "storeId" = ${actor.storeId} FOR UPDATE`;
    const product = await tx.product.findFirst({ where: { id: input.productId, storeId: actor.storeId, active: true }, select: { id: true, unit: true } });
    if (!product) throw new Error("PACKAGE_PRODUCT_NOT_FOUND");
    const factor = packageFactor(input.factor, product.unit);
    const existing = await tx.productPackage.findUnique({ where: { productId_name: { productId: product.id, name } }, include: { barcode: true } });
    if (existing) {
      if (!existing.baseQuantity.eq(factor.toString()) || existing.baseUnitSnapshot !== product.unit || (existing.barcode?.barcode || "") !== barcode) throw new Error("PACKAGE_NAME_CONFLICT");
      return existing.id;
    }
    let barcodeId: string | null = null;
    if (barcode) {
      // Never silently reinterpret a pre-existing base-unit barcode as a carton.
      if (await tx.productBarcode.findUnique({ where: { storeId_barcode: { storeId: actor.storeId, barcode } } })) throw new Error("PACKAGE_BARCODE_CONFLICT");
      if (await tx.productBarcode.count({ where: { productId: product.id, storeId: actor.storeId } }) >= 20) throw new Error("PACKAGE_BARCODE_LIMIT");
      barcodeId = (await tx.productBarcode.create({ data: { productId: product.id, storeId: actor.storeId, barcode } })).id;
    }
    const result = await tx.productPackage.create({ data: { productId: product.id, storeId: actor.storeId, name, baseQuantity: factor.toString(), baseUnitSnapshot: product.unit, barcodeId } });
    await tx.auditEvent.create({ data: { storeId: actor.storeId, actorUserId: actor.userId, action: "PRODUCT_PACKAGE_CREATED", details: JSON.stringify({ productId: product.id, packageId: result.id, name, baseQuantity: factor.toString(), baseUnit: product.unit, barcode }) } });
    return result.id;
  });
}

export async function setProductPackageActive(db: PrismaClient, actor: Actor, input: { id: string; productId: string; active: boolean }) {
  return db.$transaction(async tx => {
    const user = await tx.user.findFirst({ where: { id: actor.userId, storeId: actor.storeId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true } });
    if (!user) throw new Error("PACKAGE_FORBIDDEN");
    await tx.$queryRaw`SELECT "id" FROM "ProductPackage" WHERE "id" = ${input.id} AND "storeId" = ${actor.storeId} AND "productId" = ${input.productId} FOR UPDATE`;
    const current = await tx.productPackage.findFirst({ where: { id: input.id, productId: input.productId, storeId: actor.storeId }, include: { product: { select: { unit: true } } } });
    if (!current) throw new Error("PACKAGE_PRODUCT_NOT_FOUND");
    if (input.active && current.baseUnitSnapshot !== current.product.unit) throw new Error("PACKAGE_UNIT_CHANGED");
    if (current.active === input.active) return;
    await tx.productPackage.update({ where: { id: current.id }, data: { active: input.active } });
    await tx.auditEvent.create({ data: { storeId: actor.storeId, actorUserId: actor.userId, action: input.active ? "PRODUCT_PACKAGE_ENABLED" : "PRODUCT_PACKAGE_ARCHIVED", details: JSON.stringify({ packageId: current.id, productId: current.productId }) } });
  });
}
