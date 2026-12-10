"use server";

import "server-only";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireWorkspaceRole } from "@/lib/auth-guard";

type StaffRole = "MANAGER" | "CASHIER";

function isStaffRole(value: string): value is StaffRole {
  return value === "MANAGER" || value === "CASHIER";
}

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export async function createStaff(formData: FormData) {
  const owner = await requireWorkspaceRole(["OWNER"], "/staff");
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  const roleValue = String(formData.get("role") ?? "");

  if (
    name.length < 2 ||
    name.length > 100 ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length < 10 ||
    password.length > 128 ||
    !isStaffRole(roleValue)
  ) {
    redirect("/staff?error=validation");
  }

  const passwordHash = await bcrypt.hash(password, 12);

  try {
    await prisma.$transaction(async (tx) => {
      const staff = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: roleValue,
          storeId: owner.storeId,
        },
        select: { id: true },
      });

      await tx.auditEvent.create({
        data: {
          storeId: owner.storeId,
          actorUserId: owner.id,
          targetUserId: staff.id,
          action: "STAFF_CREATED",
          details: `role=${roleValue}`,
        },
      });
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      redirect("/staff?error=email");
    }

    throw error;
  }

  revalidatePath("/staff");
  redirect("/staff?created=1");
}

export async function updateStaff(formData: FormData) {
  const owner = await requireWorkspaceRole(["OWNER"], "/staff");
  const staffId = String(formData.get("staffId") ?? "");
  const roleValue = String(formData.get("role") ?? "");
  const active = formData.get("active") === "true";

  if (!staffId || !isStaffRole(roleValue)) {
    redirect("/staff?error=validation");
  }

  if (staffId === owner.id) {
    redirect("/staff?error=staff");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const staff = await tx.user.findFirst({
      where: {
        id: staffId,
        storeId: owner.storeId,
        role: { in: ["MANAGER", "CASHIER"] },
      },
      select: { id: true, role: true, active: true },
    });

    if (!staff) {
      return false;
    }

    await tx.user.update({
      where: { id: staff.id },
      data: {
        role: roleValue,
        active,
        authVersion: { increment: 1 },
      },
    });

    await tx.auditEvent.create({
      data: {
        storeId: owner.storeId,
        actorUserId: owner.id,
        targetUserId: staff.id,
        action: "STAFF_UPDATED",
        details: `role=${staff.role}->${roleValue};active=${staff.active}->${active}`,
      },
    });

    return true;
  });

  if (!updated) {
    redirect("/staff?error=staff");
  }

  revalidatePath("/staff");
  redirect("/staff?updated=1");
}
