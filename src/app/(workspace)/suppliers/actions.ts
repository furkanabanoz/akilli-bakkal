
"use server";

import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { createCashMovement } from "@/lib/cash";
import { prisma } from "@/lib/prisma";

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
  const supplierId = field(formData, "supplierId", 200);

  if (!supplierId) redirect("/suppliers?error=notfound");

  const updated = await prisma.supplier.updateMany({
    where: { id: supplierId, storeId: user.storeId, active: true },
    data: { active: false },
  });

  if (updated.count !== 1) redirect("/suppliers?error=notfound");

  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  redirect("/suppliers?archived=1");
}

export async function restoreSupplier(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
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

export async function recordSupplierPayment(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  const supplierId = field(formData, "supplierId", 200);
  const amount = parseAmount(field(formData, "amount", 32));
  const methodValue = field(formData, "method", 16);
  const note = field(formData, "note", 300);
  const method =
    methodValue === "CASH" || methodValue === "CARD" ? methodValue : null;

  if (!supplierId || !amount?.greaterThan(0) || !method) {
    redirect(`/suppliers/${encodeURIComponent(supplierId)}?error=validation`);
  }

  let paid: boolean;

  try {
    paid = await prisma.$transaction(async (tx) => {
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

      if (!supplier) return false;

      const entry = await tx.supplierLedgerEntry.create({
        data: {
          storeId: user.storeId,
          supplierId,
          userId: user.id,
          type: "PAYMENT",
          amount: amount.negated(),
          balanceAfter: supplier.balance,
          method,
          note: note || null,
        },
        select: { id: true },
      });

      await createCashMovement(tx, {
        storeId: user.storeId,
        userId: user.id,
        type: "SUPPLIER_PAYMENT",
        method,
        amount: amount.negated(),
        supplierLedgerEntryId: entry.id,
        note,
      });

      return true;
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CASH_SESSION_REQUIRED") {
      redirect("/cash?error=session-required");
    }
    throw error;
  }

  if (!paid) {
    redirect(`/suppliers/${encodeURIComponent(supplierId)}?error=balance`);
  }

  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${supplierId}`);
  redirect(`/suppliers/${supplierId}?payment=1`);
}
