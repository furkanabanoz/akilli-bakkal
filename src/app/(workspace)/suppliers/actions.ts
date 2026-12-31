"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { createHash as paymentHash } from "node:crypto";



import { requireOperationalAccounting } from "@/lib/accounting/status";
import { postSupplierPaymentAccounting } from "@/lib/accounting/supplier-payment";
import { tradeDocumentBalance } from "@/lib/accounting/party-positions";

import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { createCashMovement } from "@/lib/cash";
import { prisma } from "@/lib/prisma";
import { hasPaymentTillBinding, validPaymentTillBinding, samePaymentScope, type PaymentReceipt, type PaymentScope } from "@/lib/payment-recovery";

const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

function field(formData: FormData, key: string, maxLength: number) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validContact(phone: string, email: string) {
  return (
    (!phone || /^[0-9+().\s-]{5,30}$/.test(phone)) &&
    (!email ||
      (email.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
  );
}

function parseAmount(value: string) {
  const normalized = value.replace(",", ".");
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)) return null;
  const amount = new Prisma.Decimal(normalized);
  return amount.lte(MAX_AMOUNT) ? amount : null;
}

export async function createSupplier(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  await requireCommercialWrite(user.storeId, "SUPPLIERS");
  const name = field(formData, "name", 100);
  const phone = field(formData, "phone", 30);
  const email = field(formData, "email", 254).toLowerCase();

  if (name.length < 2 || !validContact(phone, email)) {
    redirect("/suppliers?error=validation");
  }

  await prisma.supplier.create({
    data: {
      storeId: user.storeId,
      name,
      phone: phone || null,
      email: email || null,
    },
  });

  revalidatePath("/suppliers");
  redirect("/suppliers?created=1");
}

export async function updateSupplier(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  await requireCommercialWrite(user.storeId, "SUPPLIERS");
  const supplierId = field(formData, "supplierId", 200);
  const name = field(formData, "name", 100);
  const phone = field(formData, "phone", 30);
  const email = field(formData, "email", 254).toLowerCase();

  if (!supplierId || name.length < 2 || !validContact(phone, email)) {
    redirect("/suppliers?error=validation");
  }

  const updated = await prisma.supplier.updateMany({
    where: { id: supplierId, storeId: user.storeId, active: true },
    data: { name, phone: phone || null, email: email || null },
  });

  if (updated.count !== 1) redirect("/suppliers?error=notfound");

  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  redirect(`/suppliers/${supplierId}?updated=1`);
}

export async function archiveSupplier(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  await requireCommercialWrite(user.storeId, "SUPPLIERS");
  const supplierId = field(formData, "supplierId", 200);

  if (!supplierId) redirect("/suppliers?error=notfound");

  // Open debts must remain payable and approved/partial orders receivable.
  // Serialize with the supplier payment row lock before archiving.
  const result = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.storeId}))`;
    await tx.$queryRaw`SELECT id FROM "Supplier" WHERE id = ${supplierId} AND "storeId" = ${user.storeId} FOR UPDATE`;
    const supplier = await tx.supplier.findFirst({
      where: { id: supplierId, storeId: user.storeId, active: true },
      select: { balance: true },
    });
    if (!supplier) return "notfound";
    if (!supplier.balance.isZero()) return "open-balance";
    const pending = await tx.procurementOrder.count({
      where: { storeId: user.storeId, supplierId, status: { in: ["DRAFT", "APPROVED", "PARTIAL"] } },
    });
    if (pending) return "open-orders";
    const updated = await tx.supplier.updateMany({
      where: { id: supplierId, storeId: user.storeId, active: true, balance: 0 },
      data: { active: false },
    });
    return updated.count === 1 ? "archived" : "notfound";
  });

  if (result !== "archived") redirect(`/suppliers?error=${result}`);
  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  redirect("/suppliers?archived=1");
}

export async function restoreSupplier(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  await requireCommercialWrite(user.storeId, "SUPPLIERS");
  const supplierId = field(formData, "supplierId", 200);

  if (!supplierId) redirect("/suppliers?error=notfound");

  const updated = await prisma.supplier.updateMany({
    where: { id: supplierId, storeId: user.storeId, active: false },
    data: { active: true },
  });

  if (updated.count !== 1) redirect("/suppliers?error=notfound");

  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  redirect("/suppliers?restored=1");
}

export async function deleteArchivedSupplier(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  await requireCommercialWrite(user.storeId, "SUPPLIERS");
  const supplierId = field(formData, "supplierId", 200);

  if (!supplierId) redirect("/suppliers?error=notfound");

  const deleted = await prisma.supplier.deleteMany({
    where: {
      id: supplierId,
      storeId: user.storeId,
      active: false,
      purchases: { none: {} },
      ledgerEntries: { none: {} },
    },
  });

  if (deleted.count !== 1) {
    redirect("/suppliers?error=cannot-delete");
  }

  revalidatePath("/suppliers");
  redirect("/suppliers?deleted=1");
}

export async function recordSupplierPayment(formData: FormData, receiptScope?: PaymentScope): Promise<PaymentReceipt> {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  const supplierId = field(formData, "supplierId", 200);
  const idempotencyKey = field(formData, "idempotencyKey", 36);
  const identity: PaymentScope = {
    storeId: user.storeId, userId: user.id, targetId: supplierId, operation: "SUPPLIER_PAYMENT",
  };
  // The pending browser command must never be applied to a newly signed-in
  // account. The optional till field is untrusted and checked against this store.
  if (receiptScope !== undefined && (!samePaymentScope(receiptScope, identity) || !validPaymentTillBinding(receiptScope))) {
    return { scope: identity, idempotencyKey, status: "unresolved", reason: "scope" };
  }
  const scope: PaymentScope = receiptScope && hasPaymentTillBinding(receiptScope)
    ? { ...identity, cashSessionId: receiptScope.cashSessionId }
    : identity;
  const receiptBase = { scope, idempotencyKey };
  function complete(): PaymentReceipt {
    if (receiptScope !== undefined) return { ...receiptBase, status: "confirmed" };
    redirect(`/suppliers/${supplierId}?payment=1`);
  }
  function reject(reason: "validation" | "balance" | "document" | "accountingTransition" | "session-required" | "session-changed" | "idempotency"): PaymentReceipt {
    if (receiptScope !== undefined) {
      return reason === "idempotency"
        ? { ...receiptBase, status: "unresolved", reason }
        : { ...receiptBase, status: "rejected", reason };
    }
    if (reason === "accountingTransition" || reason === "session-required") redirect(`/cash?error=${reason}`);
    redirect(`/suppliers/${encodeURIComponent(supplierId)}?error=${reason}`);
  }
  const amount = parseAmount(field(formData, "amount", 32));
  const methodValue = field(formData, "method", 16);
  const note = field(formData, "note", 300);
  const documentId = field(formData, "documentId", 200);
  const channel =
    methodValue === "CASH" ||
    methodValue === "BANK_TRANSFER" ||
    methodValue === "DEBIT_CARD" ||
    methodValue === "CREDIT_CARD"
      ? methodValue
      : null;

  const method =
    channel === "CASH" ? "CASH" :
    channel === "BANK_TRANSFER" ? null :
    channel ? "CARD" : null;

  if (
    !supplierId ||
    !amount?.greaterThan(0) ||
    !channel ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)
  ) {
    return reject("validation");
  }

  const requestFingerprint = paymentHash("sha256")
    .update(JSON.stringify({
      supplierId,
      userId: user.id,
      amount: amount.toFixed(2),
      channel,
      note,
      ...(documentId ? { documentId } : {}),
        ...(scope.cashSessionId !== undefined ? { cashSessionId: scope.cashSessionId } : {}),
    }))
    .digest("hex");

  const idempotencyWhere = {
    storeId_idempotencyKey: {
      storeId: user.storeId,
      idempotencyKey,
    },
  };

  const existing = await prisma.supplierLedgerEntry.findUnique({
    where: idempotencyWhere,
  });

  if (existing) {
    if (
      existing.supplierId === supplierId &&
      existing.userId === user.id &&
      existing.requestFingerprint === requestFingerprint
    ) {
      return complete();
    }

    return reject("idempotency");
  }

  // An old recoverable command has no original till. It can confirm the
  // identical committed receipt above, but cannot safely start a till write.
  // Keep legacy direct/POS redirects (no receipt scope) unchanged.
  if (receiptScope !== undefined && !hasPaymentTillBinding(scope) && channel === "CASH") {
    return { ...receiptBase, status: "unresolved", reason: "legacy-session" };
  }

  let paid: boolean;

  try {
    paid = await prisma.$transaction(async (tx) => {
      await requireOperationalAccounting(tx, user.storeId);

      const repeated = await tx.supplierLedgerEntry.findUnique({
        where: idempotencyWhere,
      });

      if (repeated) {
        if (
          repeated.supplierId === supplierId &&
          repeated.userId === user.id &&
          repeated.requestFingerprint === requestFingerprint
        ) {
          return true;
        }

        throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
      }

      // Serialize all payments for this supplier before evaluating the remaining
      // amount on any linked purchase document. Without the row lock, two
      // requests can both see the same open document balance.
      await tx.$queryRaw`SELECT id FROM "Supplier" WHERE id = ${supplierId} AND "storeId" = ${user.storeId} FOR UPDATE`;
      // A retry might have completed while this request waited for the lock.
      const committed = await tx.supplierLedgerEntry.findUnique({ where: idempotencyWhere });
      if (committed) {
        if (committed.supplierId === supplierId && committed.userId === user.id &&
            committed.requestFingerprint === requestFingerprint) return true;
        throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
      }
      if (documentId && amount.gt(await tradeDocumentBalance(tx, user.storeId, { customerId: null, supplierId }, documentId))) {
        return false;
      }
      const updated = await tx.supplier.updateMany({
        where: {
          id: supplierId,
          storeId: user.storeId,
          active: true,
          balance: { gte: amount },
        },
        data: { balance: { decrement: amount } },
      });

      if (updated.count !== 1) return false;

      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, storeId: user.storeId },
        select: { balance: true },
      });

      if (!supplier) throw new Error("PAYMENT_ACCOUNT_MISSING_AFTER_UPDATE");

      const entry = await tx.supplierLedgerEntry.create({
        data: {
          storeId: user.storeId,
          supplierId,
          userId: user.id,
          purchaseId: documentId || undefined,
          type: "PAYMENT",
          amount: amount.negated(),
          balanceAfter: supplier.balance,
          idempotencyKey,
          requestFingerprint,
          paymentChannel: channel,
          method,
          note: note || null,
        },
        select: { id: true },
      });

      await tx.auditEvent.create({ data: {
        storeId: user.storeId, actorUserId: user.id, action: "SUPPLIER_PAYMENT",
        details: JSON.stringify({ entryId: entry.id, supplierId, channel, amount: amount.toFixed(2) }),
      } });
      if (channel === "CASH") {
        await createCashMovement(tx, {
          storeId: user.storeId,
          userId: user.id,
          type: "SUPPLIER_PAYMENT",
          method: "CASH",
          amount: amount.negated(),
          supplierLedgerEntryId: entry.id,
          expectedSessionId: scope.cashSessionId,
          note,
        });
      }

      await postSupplierPaymentAccounting(tx, {
        storeId: user.storeId,
        userId: user.id,
        ledgerEntryId: entry.id,
        supplierId,
        amount,
        channel,
      });

      return true;
    });
  } catch (error) {
    // When two identical requests race, the unique ledger key may be won by
    // either transaction. Treat the second commit as a replay, not an HTTP 500.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const completed = await prisma.supplierLedgerEntry.findUnique({
        where: idempotencyWhere,
        select: { supplierId: true, userId: true, requestFingerprint: true },
      });
      if (completed) {
        if (completed.supplierId === supplierId && completed.userId === user.id &&
            completed.requestFingerprint === requestFingerprint) {
          return complete();
        }
        return reject("idempotency");
      }
    }

    if (error instanceof Error && error.message === "PAYMENT_IDEMPOTENCY_CONFLICT") {
      return reject("idempotency");
    }
    if (error instanceof Error && error.message.startsWith("POSITION_DOCUMENT")) {
      return reject("document");
    }

    if (error instanceof Error && error.message === "ACCOUNTING_TRANSITION_IN_PROGRESS") {
      return reject("accountingTransition");
    }
    if (error instanceof Error && error.message === "CASH_SESSION_REQUIRED") {
      return reject("session-required");
    }
    if (error instanceof Error && error.message === "CASH_SESSION_CHANGED") {
      return reject("session-changed");
    }
    throw error;
  }

  if (!paid) {
    return reject("balance");
  }

  revalidatePath("/accounting");
  revalidatePath("/cash");

  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  return complete();
}
