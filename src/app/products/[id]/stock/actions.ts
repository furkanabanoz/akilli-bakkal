"use server";

import { redirect } from "next/navigation";

import type { StockMovementReason } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { addStock, removeStock, StockError } from "@/lib/stock";
import type { StockResult } from "@/lib/stock";

function getText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function done(productId: string, kind: "in" | "out", r: StockResult): never {
  const qs = new URLSearchParams({
    success: kind,
    before: r.stockBefore,
    after: r.stockAfter,
  });
  redirect(`/products/${encodeURIComponent(productId)}/stock?${qs}`);
}

function fail(productId: string, kind: "in" | "out", code: string): never {
  const qs = new URLSearchParams({ error: code, form: kind });
  redirect(`/products/${encodeURIComponent(productId)}/stock?${qs}`);
}

export async function addStockAction(productId: string, formData: FormData) {
  const user = await requireRole(["OWNER", "MANAGER"]);

  let result: StockResult;

  try {
    result = await addStock(prisma, {
      storeId: user.storeId,
      userId: user.id,
      productId,
      quantity: getText(formData, "quantity"),
      note: getText(formData, "note"),
    });
  } catch (error) {
    if (error instanceof StockError) fail(productId, "in", error.code);
    console.error("Stok ekleme hatası:", error);
    fail(productId, "in", "SAVE_FAILED");
  }

  done(productId, "in", result);
}

export async function removeStockAction(
  productId: string,
  formData: FormData,
) {
  const user = await requireRole(["OWNER", "MANAGER"]);

  let result: StockResult;

  try {
    result = await removeStock(prisma, {
      storeId: user.storeId,
      userId: user.id,
      productId,
      quantity: getText(formData, "quantity"),
      reason: getText(formData, "reason") as StockMovementReason,
      note: getText(formData, "note"),
    });
  } catch (error) {
    if (error instanceof StockError) fail(productId, "out", error.code);
    console.error("Stok çıkarma hatası:", error);
    fail(productId, "out", "SAVE_FAILED");
  }

  done(productId, "out", result);
}