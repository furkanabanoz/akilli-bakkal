import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireOperationalAccounting } from "./accounting/status";
import { calculateStockSale } from "./accounting/stock-valuation";
import { createJournalEntry } from "./accounting/journal";
import { assertDocumentHasNoPositionOffset, classifyReturnCredit } from "./accounting/party-positions";
import { purchaseReturnAmounts } from "./purchase-return";

export async function returnToSupplier(actor: { storeId: string; id: string },
  input: { supplierId: string; itemId: string; reference: string; quantity: string }) {
  const { storeId, id: userId } = actor;
  const reference = input.reference.trim().toLocaleUpperCase("tr-TR");
  const raw = input.quantity.trim().replace(",", ".");
  if (!input.itemId || !reference || reference.length > 100 || !/^\d{1,9}(\.\d{1,3})?$/.test(raw))
    throw new Error("RETURN_INVALID_INPUT");
  const quantity = new Prisma.Decimal(raw);
  return prisma.$transaction(async tx => {
    await requireOperationalAccounting(tx, storeId);
    const user = await tx.user.findFirst({ where: { id: userId, storeId, active: true,
      role: { in: ["OWNER", "MANAGER"] } }, select: { id: true } });
    if (!user) throw new Error("RETURN_FORBIDDEN");
    const item = await tx.purchaseItem.findFirst({
      where: { id: input.itemId, purchase: { storeId, supplierId: input.supplierId, supplier: { storeId } }, product: { storeId } },
      include: { purchase: { select: { supplierId: true } }, product: { select: { unit: true } } },
    });
    if (!item) throw new Error("RETURN_INVALID_INPUT");
    const previous = await tx.supplierLedgerEntry.findUnique({
      where: { returnItemId_returnReference: { returnItemId: item.id, returnReference: reference } },
    });
    if (previous) {
      if (previous.storeId !== storeId || !previous.returnQuantity?.eq(quantity))
        throw new Error("RETURN_DUPLICATE");
      return previous.id;
    }
    await assertDocumentHasNoPositionOffset(tx, storeId, item.purchaseId, "SUPPLIER");
    if (item.unit !== item.product.unit || !await tx.journalEntry.findFirst({
      where: { storeId, sourceType: "PURCHASE", sourceId: item.purchaseId, status: "POSTED" },
      select: { id: true },
    })) throw new Error("RETURN_SOURCE_INVALID");
    const prior = await tx.supplierLedgerEntry.aggregate({
      where: { storeId, returnItemId: item.id }, _sum: { returnQuantity: true },
    });
    const credit = purchaseReturnAmounts({
      unit: item.unit, quantity: item.quantity.toString(), lineTotal: item.lineTotal.toFixed(2),
      netAmount: item.netAmount?.toFixed(2) ?? null, vatAmount: item.vatAmount?.toFixed(2) ?? null,
    }, prior._sum.returnQuantity?.toString() ?? "0", raw);
    const total = new Prisma.Decimal(credit.total), vat = new Prisma.Decimal(credit.vat);
    if (total.lte(0)) throw new Error("RETURN_INVALID_TOTAL");
    const productId = item.productId, supplierId = item.purchase.supplierId;
    const stock = await tx.inventory.findFirst({ where: { storeId, productId } });
    if (!stock || stock.averageCost === null) throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
    const v = calculateStockSale({ currentQuantity: stock.quantity, currentValue: stock.inventoryValue, saleQuantity: quantity });
    const updated = await tx.inventory.updateMany({
      where: { storeId, id: stock.id, quantity: stock.quantity, inventoryValue: stock.inventoryValue, averageCost: stock.averageCost },
      data: { quantity: v.quantityAfter, inventoryValue: v.valueAfter, averageCost: v.averageCost },
    });
    if (updated.count !== 1) throw new Error("STOCK_CONCURRENT_UPDATE");
    const note = "Alış iadesi · " + reference + " · " + item.productName;
    const movement = await tx.stockMovement.create({ data: {
      storeId, userId, productId, purchaseId: item.purchaseId, type: "PURCHASE_RETURN", note,
      quantityChange: quantity.negated(), stockBefore: v.quantityBefore, stockAfter: v.quantityAfter,
      unitCost: v.unitCost, valueBefore: v.valueBefore, valueAfter: v.valueAfter, valueChange: v.valueChange,
    } });
    const supplier = await tx.supplier.update({
      where: { id: supplierId, storeId }, data: { balance: { decrement: total } }, select: { balance: true },
    });
    const entry = await tx.supplierLedgerEntry.create({ data: {
      storeId, supplierId, purchaseId: item.purchaseId, userId, type: "PURCHASE_RETURN",
      amount: total.negated(), balanceAfter: supplier.balance, note, returnItemId: item.id,
      returnReference: reference, returnQuantity: quantity, returnVat: vat, returnMovementId: movement.id,
    } });
    const variance = v.costAmount.minus(credit.net);
    await createJournalEntry(tx, {
      storeId, userId, description: note, reference, sourceType: "PURCHASE_RETURN", sourceId: entry.id,
      idempotencyKey: "PURCHASE_RETURN:" + entry.id,
      lines: [
        { accountCode: "320", debit: total },
        ...(v.costAmount.gt(0) ? [{ accountCode: "153", credit: v.costAmount }] : []),
        ...(vat.gt(0) ? [{ accountCode: "391", credit: vat }] : []),
        ...(variance.isZero() ? [] : [{ accountCode: "621", description: "Alış iadesi maliyet farkı",
          ...(variance.gt(0) ? { debit: variance } : { credit: variance.abs() }) }]),
      ],
    });
    await classifyReturnCredit(tx, { storeId, userId }, {
      customerId: null, supplierId, reduction: total, reference: entry.id,
    });
    await tx.auditEvent.create({ data: { storeId, actorUserId: userId, action: "PURCHASE_RETURN",
      details: JSON.stringify({ ledgerId: entry.id, reference, itemId: item.id, quantity, credit, variance }) } });
    return entry.id;
  });
}
