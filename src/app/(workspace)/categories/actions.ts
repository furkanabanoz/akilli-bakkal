"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import "server-only";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export async function createCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/categories");
  await requireCommercialWrite(user.storeId, "INVENTORY");
  const name = String(formData.get("name") ?? "").trim();

  if (name.length < 2 || name.length > 80) {
    redirect("/categories?error=validation");
  }

  try {
    await prisma.category.create({
      data: { name, storeId: user.storeId },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      redirect("/categories?error=duplicate");
    }

    throw error;
  }

  revalidatePath("/categories");
  revalidatePath("/products");
  redirect("/categories?created=1");
}

export async function updateCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/categories");
  await requireCommercialWrite(user.storeId, "INVENTORY");
  const categoryId = String(formData.get("categoryId") ?? "");
  const name = String(formData.get("name") ?? "").trim();

  if (
    !categoryId ||
    categoryId.length > 200 ||
    name.length < 2 ||
    name.length > 80
  ) {
    redirect("/categories?error=validation");
  }

  try {
    const updated = await prisma.category.updateMany({
      where: { id: categoryId, storeId: user.storeId },
      data: { name },
    });

    if (updated.count !== 1) {
      redirect("/categories?error=notfound");
    }
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      redirect("/categories?error=duplicate");
    }

    throw error;
  }

  revalidatePath("/categories");
  revalidatePath("/products");
  redirect("/categories?updated=1");
}

export async function deleteCategory(formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/categories");
  await requireCommercialWrite(user.storeId, "INVENTORY");
  const categoryId = String(formData.get("categoryId") ?? "");

  if (!categoryId || categoryId.length > 200) {
    redirect("/categories?error=validation");
  }

  const deleted = await prisma.category.deleteMany({
    where: {
      id: categoryId,
      storeId: user.storeId,
      products: { none: {} },
    },
  });

  if (deleted.count !== 1) {
    const category = await prisma.category.findFirst({
      where: { id: categoryId, storeId: user.storeId },
      select: { id: true },
    });
    redirect(
      category
        ? "/categories?error=inuse"
        : "/categories?error=notfound",
    );
  }

  revalidatePath("/categories");
  revalidatePath("/products");
  redirect("/categories?deleted=1");
}
