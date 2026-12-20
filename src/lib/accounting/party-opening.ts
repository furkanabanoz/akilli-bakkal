import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { getAccountingStatus } from "./status";
import { ensureDefaultAccountsInTransaction } from "./accounts";
import { createJournalEntry } from "./journal";
import { parsePartyOpening } from "./party-opening-input";

export async function processPartyOpening(
  tx: Prisma.TransactionClient,
  input: { storeId: string; userId: string; text: string; note: string; preview?: string; correction?: boolean },
) {
  const requested = parsePartyOpening(input.text);
  const { storeId, userId } = input;
  const note = input.note.trim();
  if (note.length < 10 || note.length > 300) throw new Error("10–300 karakterlik açılış gerekçesi girin.");
  const status = await getAccountingStatus(tx, storeId);
  if (input.correction) {
    if (status.accountingStatus !== "ACTIVE" || !status.accountingActivatedAt) {
      throw new Error("Cari düzeltme için muhasebe etkin olmalıdır.");
    }
  } else if (status.accountingStatus !== "PREPARING") {
    throw new Error("Cari açılış yalnızca hazırlık durumunda yapılabilir.");
  }
  if (!await tx.user.findFirst({ where: { storeId, id: userId, active: true, emailVerified: true, role: "OWNER" }, select: { id: true } })) {
    throw new Error("Yetki yok.");
  }
  const memberIds = (type: "CUSTOMER" | "SUPPLIER") => requested.filter(row => row.type === type).map(row => row.id);
  const customerIds = memberIds("CUSTOMER");
  const supplierIds = memberIds("SUPPLIER");
  const select = { id: true, name: true, balance: true, ledgerEntries: {
    where: { OR: [{ storeId: { not: storeId } }, ...(input.correction ? [] : [{ type: { not: "OPENING" as const } }])] },
    select: { id: true }, take: 1,
  } } satisfies Prisma.CustomerSelect & Prisma.SupplierSelect;
  const customers = await tx.customer.findMany({
    where: { storeId, active: true, id: { in: customerIds } }, select,
  });
  const suppliers = await tx.supplier.findMany({
    where: { storeId, active: true, id: { in: supplierIds } }, select,
  });
  const customerOpenings = await tx.customerLedgerEntry.groupBy({
    by: ["customerId"], where: { storeId, type: "OPENING", customerId: { in: customerIds } },
    _sum: { amount: true }, _count: { _all: true },
  });
  const supplierOpenings = await tx.supplierLedgerEntry.groupBy({
    by: ["supplierId"], where: { storeId, type: "OPENING", supplierId: { in: supplierIds } },
    _sum: { amount: true }, _count: { _all: true },
  });
  const normalTotals = {
    CUSTOMER: new Map<string, Prisma.Decimal>(),
    SUPPLIER: new Map<string, Prisma.Decimal>(),
  };
  if (input.correction) {
    const customerMovements = await tx.customerLedgerEntry.groupBy({
      by: ["customerId"], where: { storeId, type: { not: "OPENING" }, customerId: { in: customerIds } },
      _sum: { amount: true },
    });
    const supplierMovements = await tx.supplierLedgerEntry.groupBy({
      by: ["supplierId"], where: { storeId, type: { not: "OPENING" }, supplierId: { in: supplierIds } },
      _sum: { amount: true },
    });
    for (const row of customerMovements) if (row._sum.amount) normalTotals.CUSTOMER.set(row.customerId, row._sum.amount);
    for (const row of supplierMovements) if (row._sum.amount) normalTotals.SUPPLIER.set(row.supplierId, row._sum.amount);
  }
  const aggregates = {
    CUSTOMER: new Map(customerOpenings.map(row => [row.customerId, row])),
    SUPPLIER: new Map(supplierOpenings.map(row => [row.supplierId, row])),
  };
  const byType = { CUSTOMER: new Map(customers.map(row => [row.id, row])), SUPPLIER: new Map(suppliers.map(row => [row.id, row])) };
  const rows = requested.map(row => {
    const party = byType[row.type].get(row.id);
    if (!party) throw new Error("Etkin cari bu mağazada bulunamadı.");
    const history = aggregates[row.type].get(row.id);
    if (input.correction && !history) throw new Error("Cari düzeltme için mevcut bir devir kaydı gerekir.");
    const opening = history?._sum.amount ?? new Prisma.Decimal(0);
    const normal = normalTotals[row.type].get(row.id) ?? new Prisma.Decimal(0);
    const nextBalance = normal.plus(row.balance);
    if (party.ledgerEntries.length || !party.balance.eq(opening.plus(normal))) {
      throw new Error("Normal hareketi veya doğrulanmamış bakiyesi olan cari değiştirilemez.");
    }
    if (nextBalance.lt(0) || nextBalance.gte("10000000000")) throw new Error("Cari toplam bakiye izin verilen aralık dışında.");
    return {
      ...row, name: party.name, previous: opening.toFixed(2), revision: history?._count._all ?? 0,
      currentBalance: party.balance.toFixed(2), nextBalance: nextBalance.toFixed(2),
    };
  });
  const token = createHash("sha256").update(JSON.stringify([storeId, userId, status.accountingStatus, note, rows])).digest("hex");
  if (input.preview === undefined) return { token, rows };
  if (input.preview !== token) throw new Error("Önizleme güncel değil. Yeniden kontrol edin.");
  const changes = rows.filter(row => row.previous !== row.balance);
  if (!changes.length) return { rows, applied: 0 };
  const accounts = await ensureDefaultAccountsInTransaction(tx, storeId);
  if (!accounts.some(account => account.code === "500" && account.isActive && account.type === "EQUITY")) {
    throw new Error("Açılış karşı hesabı 500 etkin bir özkaynak hesabı olmalı.");
  }
  for (const row of changes) {
    const target = new Prisma.Decimal(row.nextBalance);
    const delta = new Prisma.Decimal(row.balance).minus(row.previous);
    const data = { storeId, userId, type: "OPENING" as const, amount: delta, balanceAfter: target, note };
    const where = { storeId, id: row.id, balance: new Prisma.Decimal(row.currentBalance) };
    const updated = row.type === "CUSTOMER"
      ? await tx.customer.updateMany({ where, data: { balance: target } })
      : await tx.supplier.updateMany({ where, data: { balance: target } });
    if (updated.count !== 1) throw new Error("Cari bakiye değişti. Yeniden önizleyin.");
    const entry = row.type === "CUSTOMER"
      ? await tx.customerLedgerEntry.create({ data: { ...data, customerId: row.id } })
      : await tx.supplierLedgerEntry.create({ data: { ...data, supplierId: row.id } });
    const signedDebit = row.type === "CUSTOMER" ? delta : delta.negated();
    const code = row.type === "CUSTOMER" ? "120" : "320";
    await createJournalEntry(tx, {
      storeId, userId, description: input.correction ? "Cari devir düzeltmesi" : "Cari devir farkı", reference: note,
      sourceType: "OPENING_BALANCE", sourceId: entry.id, idempotencyKey: `PARTY_OPENING:${entry.id}`,
      lines: [
        { accountCode: signedDebit.gt(0) ? code : "500", debit: delta.abs() },
        { accountCode: signedDebit.gt(0) ? "500" : code, credit: delta.abs() },
      ],
    });
  }
  await tx.auditEvent.create({ data: { storeId, actorUserId: userId, action: input.correction ? "PARTY_OPENING_CORRECTED" : "PARTY_OPENING_APPLIED",
    details: JSON.stringify({ note, changes }) } });
  return { rows, applied: changes.length };
}
