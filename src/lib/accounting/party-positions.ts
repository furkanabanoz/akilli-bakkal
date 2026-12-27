import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { createCashMovement } from "@/lib/cash";
import { ensureDefaultAccountsInTransaction } from "./accounts";
import { createJournalEntry } from "./journal";
import { getAccountingStatus } from "./status";
import { getAccountingReconciliation } from "./reconciliation";

type Tx = Prisma.TransactionClient;
type Actor = { storeId: string; userId: string };
type Party = { customerId: string | null; supplierId: string | null };
type Kind = "ORDER_ADVANCE" | "EXCESS" | "RETURN";
type Origin = "CASH" | "BANK" | "OPENING" | "REVIEW";
const maximum = new Prisma.Decimal("9999999999.99");
const zero = new Prisma.Decimal(0);

export function positionAccount(position: Party & { kind: string }) {
  if (position.customerId) return position.kind === "ORDER_ADVANCE" ? "340" : "329";
  return position.kind === "ORDER_ADVANCE" ? "159" : "127";
}

export function remainingPosition(events: { id: string; kind: string; amount: Prisma.Decimal; reversalOf: string | null }[]) {
  const reversed = new Set(events.flatMap(event => event.reversalOf ? [event.reversalOf] : []));
  return events.reduce((balance, event) => {
    if (reversed.has(event.id) || event.kind === "REVERSE") return balance;
    return event.kind === "OPEN" ? balance.plus(event.amount) : balance.minus(event.amount);
  }, zero);
}

function assertAmount(amount: Prisma.Decimal) {
  if (!amount.isFinite() || amount.lte(0) || amount.gt(maximum) || amount.decimalPlaces() > 2) {
    throw new Error("POSITION_AMOUNT");
  }
}

async function authorize(tx: Tx, actor: Actor, ownerOnly = false) {
  const status = await getAccountingStatus(tx, actor.storeId);
  const user = await tx.user.findFirst({
    where: { id: actor.userId, storeId: actor.storeId, active: true, emailVerified: true,
      role: { in: ownerOnly ? ["OWNER"] : ["OWNER", "MANAGER"] } },
    select: { id: true },
  });
  if (!user) throw new Error("POSITION_FORBIDDEN");
  return status.accountingStatus;
}

async function readParty(tx: Tx, storeId: string, party: Party, activeOnly = true) {
  const where = { storeId, ...(activeOnly ? { active: true } : {}) };
  const row = party.customerId
    ? await tx.customer.findFirst({ where: { ...where, id: party.customerId }, select: { balance: true } })
    : party.supplierId
      ? await tx.supplier.findFirst({ where: { ...where, id: party.supplierId }, select: { balance: true } })
      : null;
  if (!row || Boolean(party.customerId) === Boolean(party.supplierId)) throw new Error("POSITION_PARTY");
  return row.balance;
}

async function moveTrade(tx: Tx, actor: Actor, party: Party, delta: Prisma.Decimal, note: string, documentId?: string) {
  if (party.customerId) {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${party.customerId} AND "storeId" = ${actor.storeId} FOR UPDATE`;
    const openProductCredit = await tx.productCreditLine.count({ where: { storeId: actor.storeId, customerId: party.customerId, remainingQuantity: { gt: 0 } } });
    if (openProductCredit) throw new Error("POSITION_DOCUMENT_PRODUCT_CREDIT");
  }
  const before = await readParty(tx, actor.storeId, party, false);
  const balanceAfter = before.plus(delta);
  if (balanceAfter.abs().gt(maximum)) throw new Error("POSITION_AMOUNT");
  const data = { storeId: actor.storeId, userId: actor.userId, amount: delta, balanceAfter, type: "OFFSET" as const, note };
  if (party.customerId) {
    await tx.customer.update({ where: { id: party.customerId, storeId: actor.storeId }, data: { balance: balanceAfter } });
    await tx.customerLedgerEntry.create({ data: { ...data, customerId: party.customerId, saleId: documentId } });
  } else if (party.supplierId) {
    await tx.supplier.update({ where: { id: party.supplierId, storeId: actor.storeId }, data: { balance: balanceAfter } });
    await tx.supplierLedgerEntry.create({ data: { ...data, supplierId: party.supplierId, purchaseId: documentId } });
  }
}

async function post(tx: Tx, actor: Actor, eventId: string, debit: string, credit: string, amount: Prisma.Decimal, reference: string) {
  const accounts = await ensureDefaultAccountsInTransaction(tx, actor.storeId);
  for (const code of [debit, credit]) {
    const expected = ["320", "329", "340"].includes(code) ? "LIABILITY" : code === "500" ? "EQUITY" : "ASSET";
    if (!accounts.some(account => account.code === code && account.type === expected && account.isActive)) {
      throw new Error("POSITION_ACCOUNT");
    }
  }
  await createJournalEntry(tx, {
    ...actor, description: "Cari pozisyon hareketi", reference, sourceType: "MANUAL", sourceId: eventId,
    idempotencyKey: `PARTY_POSITION:${eventId}`, lines: [{ accountCode: debit, debit: amount }, { accountCode: credit, credit: amount }],
  });
}

export async function openPartyPosition(tx: Tx, actor: Actor, input: Party & {
  kind: Kind; origin: Origin; reference: string; amount: Prisma.Decimal; requestKey: string;
}) {
  assertAmount(input.amount);
  const status = await authorize(tx, actor, input.origin === "OPENING" || input.origin === "REVIEW");
  if (status !== (input.origin === "OPENING" ? "PREPARING" : "ACTIVE")) throw new Error("POSITION_STATUS");
  if (!input.reference.trim() || input.reference.length > 200 ||
    (input.kind === "RETURN" && ["CASH", "BANK"].includes(input.origin))) throw new Error("POSITION_REFERENCE");
  const existing = await tx.partyPosition.findUnique({ where: { storeId_requestKey: { storeId: actor.storeId, requestKey: input.requestKey } } });
  if (existing) {
    if (existing.customerId !== input.customerId || existing.supplierId !== input.supplierId || existing.origin !== input.origin ||
      existing.kind !== input.kind || existing.reference !== input.reference || !existing.amount.eq(input.amount)) throw new Error("POSITION_REPLAY");
    return existing.id;
  }
  const balance = await readParty(tx, actor.storeId, input);
  if (input.kind === "EXCESS" && (input.origin === "CASH" || input.origin === "BANK") && balance.gt(0)) {
    throw new Error("POSITION_SETTLE_EXISTING");
  }
  if (input.origin === "REVIEW") {
    const where = { storeId: actor.storeId };
    const ledger = input.customerId
      ? await tx.customerLedgerEntry.aggregate({ where: { ...where, customerId: input.customerId }, _sum: { amount: true } })
      : await tx.supplierLedgerEntry.aggregate({ where: { ...where, supplierId: input.supplierId! }, _sum: { amount: true } });
    const totals = await getAccountingReconciliation(tx, actor.storeId);
    if (balance.gt(input.amount.negated()) || !balance.eq(ledger._sum.amount ?? 0) ||
      !(input.customerId ? totals.customers : totals.suppliers).difference.isZero()) {
      throw new Error("POSITION_REVIEW_BALANCE");
    }
  }
  const position = await tx.partyPosition.create({ data: { ...input, storeId: actor.storeId } });
  const event = await tx.partyPositionEvent.create({ data: { positionId: position.id, requestKey: input.requestKey, kind: "OPEN", amount: input.amount } });
  const counter = input.origin === "OPENING" ? "500" : input.origin === "REVIEW" ? (input.customerId ? "120" : "320")
    : input.origin === "CASH" ? "100" : "102";
  const control = positionAccount(position);
  await post(tx, actor, event.id, input.customerId ? counter : control, input.customerId ? control : counter, input.amount, input.reference);
  if (input.origin === "REVIEW") await moveTrade(tx, actor, input, input.amount, `Sınıflandırma · ${input.reference}`);
  if (input.origin === "CASH") await createCashMovement(tx, {
    ...actor, method: "CASH", type: input.customerId ? "CUSTOMER_PAYMENT" : "SUPPLIER_PAYMENT",
    amount: input.customerId ? input.amount : input.amount.negated(), note: `Cari pozisyon ${position.id}`,
  });
  return position.id;
}

export async function applyPartyPosition(tx: Tx, actor: Actor, input: {
  positionId: string; documentId: string; amount: Prisma.Decimal; requestKey: string;
}) {
  assertAmount(input.amount);
  if (await authorize(tx, actor) !== "ACTIVE") throw new Error("POSITION_STATUS");
  const position = await tx.partyPosition.findFirst({
    where: { id: input.positionId, storeId: actor.storeId }, include: { events: true },
  });
  if (!position) throw new Error("POSITION_NOT_FOUND");
  const repeated = position.events.find(event => event.requestKey === input.requestKey);
  if (repeated) {
    if (repeated.kind !== "APPLY" || repeated.documentId !== input.documentId || !repeated.amount.eq(input.amount)) throw new Error("POSITION_REPLAY");
    return repeated.id;
  }
  const { customerId, supplierId } = position;
  const storeId = actor.storeId;
  const documentBalance = await tradeDocumentBalance(tx, storeId, position, input.documentId);
  const trade = await readParty(tx, storeId, position);
  if (input.amount.gt(Prisma.Decimal.min(trade, documentBalance, remainingPosition(position.events)))) throw new Error("POSITION_AVAILABLE");
  const event = await tx.partyPositionEvent.create({ data: { ...input, kind: "APPLY" } });
  await moveTrade(tx, actor, position, input.amount.negated(), `Mahsup · ${position.reference}`, input.documentId);
  const control = positionAccount(position);
  await post(tx, actor, event.id, customerId ? control : "320", supplierId ? control : "120", input.amount, input.documentId);
  return event.id;
}

export async function tradeDocumentBalance(tx: Tx, storeId: string, party: Party, documentId: string) {
  const { customerId, supplierId } = party;
  if (Boolean(customerId) === Boolean(supplierId)) throw new Error("POSITION_DOCUMENT");
  const document = await tx.journalEntry.findFirst({
    where: { storeId, sourceId: documentId, sourceType: customerId ? "SALE" : "PURCHASE", status: "POSTED" },
    select: { id: true, createdAt: true },
  });
  if (!document) throw new Error("POSITION_DOCUMENT");
  const unallocated = customerId
    ? await tx.customerLedgerEntry.count({ where: { storeId, customerId, type: "PAYMENT", saleId: null, createdAt: { gte: document.createdAt } } })
    : await tx.supplierLedgerEntry.count({ where: { storeId, supplierId: supplierId!, type: "PAYMENT", purchaseId: null, createdAt: { gte: document.createdAt } } });
  if (unallocated) throw new Error("POSITION_DOCUMENT_REVIEW");
  const { _sum } = customerId
    ? await tx.customerLedgerEntry.aggregate({ where: { storeId, customerId, saleId: documentId }, _sum: { amount: true } })
    : await tx.supplierLedgerEntry.aggregate({ where: { storeId, supplierId: supplierId!, purchaseId: documentId }, _sum: { amount: true } });
  if (!_sum.amount) throw new Error("POSITION_DOCUMENT");
  return _sum.amount;
}

export async function reversePartyPosition(tx: Tx, actor: Actor, input: { eventId: string; requestKey: string }) {
  const status = await authorize(tx, actor, true);
  const original = await tx.partyPositionEvent.findFirst({
    where: { id: input.eventId, position: { storeId: actor.storeId } },
    include: { position: { include: { events: true } } },
  });
  if (!original || original.kind === "REVERSE") throw new Error("POSITION_NOT_FOUND");
  const { position } = original;
  const prior = position.events.find(event => event.reversalOf === original.id);
  if (prior) return prior.id;
  if (position.events.some(event => event.requestKey === input.requestKey)) throw new Error("POSITION_REPLAY");
  if (status !== "ACTIVE" && (status !== "PREPARING" || position.origin !== "OPENING")) throw new Error("POSITION_STATUS");
  const opening = original.kind === "OPEN";
  if (opening && !remainingPosition(position.events).eq(position.amount)) throw new Error("POSITION_HAS_APPLICATIONS");
  const journal = await tx.journalEntry.findUniqueOrThrow({
    where: { storeId_idempotencyKey: { storeId: actor.storeId, idempotencyKey: `PARTY_POSITION:${original.id}` } },
    include: { lines: { include: { account: true } } },
  });
  const debit = journal.lines.find(line => line.credit.gt(0))?.account.code;
  const credit = journal.lines.find(line => line.debit.gt(0))?.account.code;
  if (!debit || !credit || journal.lines.length !== 2) throw new Error("POSITION_ACCOUNT");
  const event = await tx.partyPositionEvent.create({ data: {
    positionId: position.id, requestKey: input.requestKey, kind: "REVERSE", reversalOf: original.id,
    amount: original.amount, documentId: original.documentId,
  } });
  await post(tx, actor, event.id, debit, credit, original.amount, `Ters kayıt · ${original.id}`);
  if (original.kind === "APPLY" || (opening && (position.origin === "REVIEW" || position.origin === "RETURN_DOCUMENT"))) await moveTrade(tx, actor, position,
    opening ? original.amount.negated() : original.amount, `Ters kayıt · ${original.id}`, original.documentId ?? undefined);
  if (opening && position.origin === "CASH") await createCashMovement(tx, {
    ...actor, method: "CASH", type: position.customerId ? "CUSTOMER_PAYMENT" : "SUPPLIER_PAYMENT",
    amount: position.customerId ? original.amount.negated() : original.amount, note: `Cari pozisyon iadesi ${position.id}`,
  });
  if (original.kind === "SETTLE_CASH") await createCashMovement(tx, {
    ...actor, method: "CASH", type: position.customerId ? "MANUAL_IN" : "MANUAL_OUT",
    amount: position.customerId ? original.amount : original.amount.negated(), note: `Cari pozisyon iade ters kaydı ${position.id}`,
  });
  return event.id;
}

export async function settlePartyPosition(tx: Tx, actor: Actor, input: {
  positionId: string; amount: Prisma.Decimal; requestKey: string; channel: "CASH" | "BANK";
}) {
  assertAmount(input.amount);
  if (await authorize(tx, actor, true) !== "ACTIVE") throw new Error("POSITION_STATUS");
  const { positionId, amount, requestKey, channel } = input;
  const position = await tx.partyPosition.findFirst({ where: { id: positionId, storeId: actor.storeId }, include: { events: true } });
  if (!position) throw new Error("POSITION_NOT_FOUND");
  const kind = channel === "CASH" ? "SETTLE_CASH" : "SETTLE_BANK";
  const repeated = position.events.find(event => event.requestKey === requestKey);
  if (repeated) {
    if (repeated.kind !== kind || !repeated.amount.eq(amount)) throw new Error("POSITION_REPLAY");
    return repeated.id;
  }
  if (amount.gt(remainingPosition(position.events))) throw new Error("POSITION_AVAILABLE");
  const event = await tx.partyPositionEvent.create({ data: { positionId, kind, amount, requestKey } });
  const control = positionAccount(position);
  const treasury = channel === "CASH" ? "100" : "102";
  await post(tx, actor, event.id, position.customerId ? control : treasury, position.customerId ? treasury : control, amount, position.reference);
  if (channel === "CASH") await createCashMovement(tx, {
    ...actor, method: "CASH", type: position.customerId ? "MANUAL_OUT" : "MANUAL_IN", amount: position.customerId ? amount.negated() : amount,
    note: `Cari pozisyon kapama ${positionId}`,
  });
  return event.id;
}

// Called only after a posted return in the same store-locked transaction.
// Pre-existing negative trade balances remain in the legacy account for review.
export async function classifyReturnCredit(tx: Tx, actor: Actor, input: Party & {
  reference: string; reduction: Prisma.Decimal;
}) {
  if (input.reduction.lte(0) || await authorize(tx, actor) !== "ACTIVE") return;
  const after = await readParty(tx, actor.storeId, input, false);
  const before = after.plus(input.reduction);
  const amount = Prisma.Decimal.max(zero, after.negated()).minus(Prisma.Decimal.max(zero, before.negated()));
  if (amount.lte(0)) return;
  const requestKey = `RETURN:${input.customerId ? "C" : "S"}:${input.reference}`;
  const position = await tx.partyPosition.create({ data: {
    storeId: actor.storeId, customerId: input.customerId, supplierId: input.supplierId,
    origin: "RETURN_DOCUMENT", kind: "RETURN", reference: input.reference, amount, requestKey,
  } });
  const event = await tx.partyPositionEvent.create({ data: {
    positionId: position.id, requestKey, kind: "OPEN", amount,
  } });
  await post(tx, actor, event.id, input.customerId ? "120" : "127", input.customerId ? "329" : "320", amount, input.reference);
  await moveTrade(tx, actor, input, amount, `İade kaynaklı cari pozisyon · ${input.reference}`);
}

export async function assertDocumentHasNoPositionOffset(tx: Tx, storeId: string, documentId: string, side: "CUSTOMER" | "SUPPLIER") {
  const events = await tx.partyPositionEvent.findMany({
    where: { documentId, position: { storeId, ...(side === "CUSTOMER" ? { customerId: { not: null } } : { supplierId: { not: null } }) } },
    select: { id: true, kind: true, reversalOf: true },
  });
  const reversed = new Set(events.map(event => event.reversalOf));
  if (events.some(event => event.kind === "APPLY" && !reversed.has(event.id))) throw new Error("REVERSE_POSITION_OFFSET_FIRST");
}
