"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { requireOperationalAccounting } from "@/lib/accounting/status";
import { ensureDefaultAccountsInTransaction } from "@/lib/accounting/accounts";
import { createJournalEntry } from "@/lib/accounting/journal";
import { tradeDocumentBalance } from "@/lib/accounting/party-positions";


import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { createCashMovement } from "@/lib/cash";
import { prisma } from "@/lib/prisma";
import { hasPaymentTillBinding, validPaymentTillBinding, samePaymentScope, type PaymentReceipt, type PaymentScope } from "@/lib/payment-recovery";

const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

export async function saveCreditTerms(customerId: string, form: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  await requireCommercialWrite(user.storeId, "CUSTOMERS");
  const rawLimit = String(form.get("creditLimit") ?? "").trim().replace(",", ".");
  const rawDays = String(form.get("paymentTermDays") ?? "").trim();
  const policy = String(form.get("creditPolicy") ?? "");
  const url = `/customers/${encodeURIComponent(customerId)}`;
  if ((rawLimit && !/^\d{1,10}(?:\.\d{1,2})?$/.test(rawLimit))
    || (rawDays && (!/^\d{1,3}$/.test(rawDays) || Number(rawDays) > 365))
    || !["BLOCK", "APPROVAL", "WARN"].includes(policy)) redirect(`${url}?error=creditTerms`);
  const result = await prisma.customer.updateMany({
    where: { id: customerId, storeId: user.storeId, active: true },
    data: {
      creditLimit: rawLimit ? new Prisma.Decimal(rawLimit) : null,
      paymentTermDays: rawDays ? Number(rawDays) : null,
      creditPolicy: policy,
      creditNote: field(form, "creditNote", 500) || null,
      customerGroup: field(form, "customerGroup", 80) || null,
    },
  });
  if (!result.count) redirect("/customers");
  revalidatePath(url);
  redirect(`${url}?updated=1`);
}

function field(formData: FormData, key: string, maxLength: number) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function parseAmount(value: string) {
  const normalized = value.replace(",", ".");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(normalized)) return null;
  const amount = new Prisma.Decimal(normalized);
  return amount.greaterThan(0) && amount.lte(MAX_AMOUNT) ? amount : null;
}

function validContact(phone: string, email: string) {
  return (
    (!phone || /^[0-9+().\s-]{5,30}$/.test(phone)) &&
    (!email ||
      (email.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
  );
}

export async function createCustomer(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  await requireCommercialWrite(user.storeId, "CUSTOMERS");
  const name = field(formData, "name", 100);
  const phone = field(formData, "phone", 30);
  const email = field(formData, "email", 254).toLowerCase();

  if (name.length < 2 || !validContact(phone, email)) {
    redirect("/customers?error=validation");
  }

  const customer = await prisma.customer.create({
    data: {
      storeId: user.storeId,
      name,
      phone: phone || null,
      email: email || null,
    },
    select: { id: true },
  });

  revalidatePath("/customers");
  redirect(`/customers/${customer.id}?created=1`);
}

export async function updateCustomer(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  await requireCommercialWrite(user.storeId, "CUSTOMERS");
  const customerId = field(formData, "customerId", 200);
  const name = field(formData, "name", 100);
  const phone = field(formData, "phone", 30);
  const email = field(formData, "email", 254).toLowerCase();

  if (!customerId || name.length < 2 || !validContact(phone, email)) {
    redirect("/customers?error=validation");
  }

  const result = await prisma.customer.updateMany({
    where: { id: customerId, storeId: user.storeId },
    data: { name, phone: phone || null, email: email || null },
  });
  if (result.count !== 1) redirect("/customers?error=notfound");

  revalidatePath("/customers");
  revalidatePath("/accounting");
  revalidatePath("/cash");
  revalidatePath(`/customers/${customerId}`);
  redirect(`/customers/${customerId}?updated=1`);
}

export async function archiveCustomer(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  await requireCommercialWrite(user.storeId, "CUSTOMERS");
  const customerId = field(formData, "customerId", 200);
  if (!customerId) redirect("/customers?error=notfound");

  // Serialize with sales, activation and product-credit settlement so an
  // account cannot be archived while an outstanding quantity is being created.
  const result = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.storeId}))`;
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} AND "storeId" = ${user.storeId} FOR UPDATE`;
    const customer = await tx.customer.findFirst({
      where: { id: customerId, storeId: user.storeId, active: true },
      select: { productCreditEnabled: true, balance: true },
    });
    if (!customer) return "notfound";
    const open = await tx.productCreditLine.count({
      where: { storeId: user.storeId, customerId, remainingQuantity: { gt: 0 } },
    });
    if (open || (customer.productCreditEnabled && !customer.balance.isZero())) return "productCreditArchive";
    const archived = await tx.customer.updateMany({
      where: { id: customerId, storeId: user.storeId, active: true },
      data: { active: false },
    });
    return archived.count === 1 ? "archived" : "notfound";
  });
  if (result === "productCreditArchive") redirect(`/customers/${encodeURIComponent(customerId)}?error=productCreditArchive`);
  if (result !== "archived") redirect("/customers?error=notfound");

  revalidatePath("/customers");
  revalidatePath("/accounting");
  revalidatePath("/cash");
  revalidatePath(`/customers/${customerId}`);
  redirect(`/customers/${customerId}?archived=1`);
}

export async function restoreCustomer(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  await requireCommercialWrite(user.storeId, "CUSTOMERS");
  const customerId = field(formData, "customerId", 200);
  if (!customerId) redirect("/customers?tab=archived&error=notfound");

  // Match the archival/sale lock order. Restore only the status; never alter
  // credit settings, balances, ledger rows, stock or financial documents.
  const restored = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.storeId}))`;
    return tx.customer.updateMany({
      where: { id: customerId, storeId: user.storeId, active: false },
      data: { active: true },
    });
  });
  if (restored.count !== 1) redirect("/customers?tab=archived&error=notfound");

  revalidatePath("/customers");
  revalidatePath("/accounting");
  revalidatePath("/cash");
  revalidatePath(`/customers/${customerId}`);
  redirect(`/customers/${encodeURIComponent(customerId)}?restored=1`);
}

export async function recordCustomerPayment(formData: FormData, receiptScope?: PaymentScope): Promise<PaymentReceipt> {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  const customerId = field(formData, "customerId", 200);
  const idempotencyKey = field(formData, "idempotencyKey", 36);
  const identity: PaymentScope = {
    storeId: user.storeId, userId: user.id, targetId: customerId, operation: "CUSTOMER_PAYMENT",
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
    redirect(`/customers/${customerId}?payment=1`);
  }
  function reject(reason: "validation" | "balance" | "document" | "accountingTransition" | "session-required" | "session-changed" | "idempotency"): PaymentReceipt {
    if (receiptScope !== undefined) {
      return reason === "idempotency"
        ? { ...receiptBase, status: "unresolved", reason }
        : { ...receiptBase, status: "rejected", reason };
    }
    if (reason === "accountingTransition" || reason === "session-required") redirect(`/cash?error=${reason}`);
    redirect(`/customers/${encodeURIComponent(customerId)}?error=${reason}`);
  }
  const amount = parseAmount(field(formData, "amount", 32));
  const methodValue = field(formData, "method", 16);
  const note = field(formData, "note", 300);
  const documentId = field(formData, "documentId", 200);
  const method =
    methodValue === "CASH" || methodValue === "CARD"
      ? methodValue
      : null;

  if (
    !customerId ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      idempotencyKey,
    ) ||
    !amount ||
    !method
  ) {
    return reject("validation");
  }

  const requestFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        customerId,
        userId: user.id,
        amount: amount.toFixed(2),
        method,
        note,
        ...(documentId ? { documentId } : {}),
        ...(scope.cashSessionId !== undefined ? { cashSessionId: scope.cashSessionId } : {}),
      }),
    )
    .digest("hex");
  const idempotencyWhere = {
    storeId_idempotencyKey: {
      storeId: user.storeId,
      idempotencyKey,
    },
  };
  const existingEntry = await prisma.customerLedgerEntry.findUnique({
    where: idempotencyWhere,
    select: {
      customerId: true,
      userId: true,
      requestFingerprint: true,
    },
  });
  if (existingEntry) {
    if (
      existingEntry.customerId === customerId &&
      existingEntry.userId === user.id &&
      existingEntry.requestFingerprint === requestFingerprint
    ) {
      return complete();
    }
    return reject("idempotency");
  }

  // An old recoverable command has no original till. It can confirm the
  // identical committed receipt above, but cannot safely start a till write.
  // Keep legacy direct/POS redirects (no receipt scope) unchanged.
  if (receiptScope !== undefined && !hasPaymentTillBinding(scope)) {
    return { ...receiptBase, status: "unresolved", reason: "legacy-session" };
  }

  let result: boolean;
  try {
    result = await prisma.$transaction(async (tx) => {
      await requireOperationalAccounting(tx, user.storeId);

      const repeated = await tx.customerLedgerEntry.findUnique({
        where: idempotencyWhere,
      });

      if (repeated) {
        if (
          repeated.customerId === customerId &&
          repeated.userId === user.id &&
          repeated.requestFingerprint === requestFingerprint
        ) {
          return true;
        }

        throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
      }

      await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} AND "storeId" = ${user.storeId} FOR UPDATE`;
      // A retry can complete while this request waits for the account lock.
      const committed = await tx.customerLedgerEntry.findUnique({ where: idempotencyWhere });
      if (committed) {
        if (committed.customerId === customerId && committed.userId === user.id &&
            committed.requestFingerprint === requestFingerprint) return true;
        throw new Error("PAYMENT_IDEMPOTENCY_CONFLICT");
      }
      const reserved = await tx.productCreditLine.aggregate({
        where: { storeId: user.storeId, customerId, remainingQuantity: { gt: 0 } },
        _sum: { remainingOriginalAmount: true },
      });
      const protectedAmount = reserved._sum.remainingOriginalAmount ?? new Prisma.Decimal(0);
      if (protectedAmount.gt(0)) {
        const account = await tx.customer.findFirst({ where: { id: customerId, storeId: user.storeId }, select: { balance: true } });
        if (!account || amount.gt(account.balance.minus(protectedAmount))) return false;
      }
      if (documentId && await tx.productCreditLine.count({ where: { storeId: user.storeId, customerId, saleItem: { saleId: documentId } } })) return false;
      if (documentId && amount.gt(await tradeDocumentBalance(tx, user.storeId, { customerId, supplierId: null }, documentId))) {
        return false;
      }
      const updated = await tx.customer.updateMany({
        where: {
          id: customerId,
          storeId: user.storeId,
          balance: { gte: amount },
        },
        data: { balance: { decrement: amount } },
      });
      if (updated.count !== 1) return false;

      const customer = await tx.customer.findFirst({
        where: { id: customerId, storeId: user.storeId },
        select: { balance: true },
      });
      if (!customer) throw new Error("PAYMENT_ACCOUNT_MISSING_AFTER_UPDATE");

      const entry = await tx.customerLedgerEntry.create({
        data: {
          storeId: user.storeId,
          customerId,
          userId: user.id,
          saleId: documentId || undefined,
          type: "PAYMENT",
          amount: amount.negated(),
          balanceAfter: customer.balance,
          idempotencyKey,
          requestFingerprint,
          method,
          note: note || null,
        },
        select: { id: true },
      });
      await tx.auditEvent.create({ data: {
        storeId: user.storeId, actorUserId: user.id, action: "CUSTOMER_PAYMENT",
        details: JSON.stringify({ entryId: entry.id, customerId, method, amount: amount.toFixed(2) }),
      } });
      await createCashMovement(tx, {
        storeId: user.storeId,
        userId: user.id,
        type: "CUSTOMER_PAYMENT",
        method,
        amount,
        customerLedgerEntryId: entry.id,
        expectedSessionId: scope.cashSessionId,
        note,
      });

      await ensureDefaultAccountsInTransaction(tx, user.storeId);

      await createJournalEntry(tx, {
        storeId: user.storeId,
        userId: user.id,
        description: "Müşteri borç tahsilatı",
        sourceType: "CUSTOMER_PAYMENT",
        sourceId: entry.id,
        reference: customerId,
        idempotencyKey: `CUSTOMER_PAYMENT:${entry.id}`,
        lines: [
          {
            accountCode: method === "CASH" ? "100" : "108",
            debit: amount,
          },
          {
            accountCode: "120",
            credit: amount,
          },
        ],
      });

      return true;
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      const concurrentEntry = await prisma.customerLedgerEntry.findUnique({
        where: idempotencyWhere,
        select: {
          customerId: true,
          userId: true,
          requestFingerprint: true,
        },
      });
      if (concurrentEntry) {
        if (
          concurrentEntry.customerId === customerId &&
          concurrentEntry.userId === user.id &&
          concurrentEntry.requestFingerprint === requestFingerprint
        ) {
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

  if (!result) {
    return reject("balance");
  }

  revalidatePath("/accounting");
  revalidatePath("/cash");
  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  return complete();
}
