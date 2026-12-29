"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { redirect } from "next/navigation";

import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import {
  addStock,
  setStockCount,
  StockError,
} from "@/lib/stock";
import type { StockResult } from "@/lib/stock";
import { recordStockWaste } from "@/lib/stock-waste";

function getText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function done(
  productId: string,
  kind: "in" | "out" | "count",
  r: StockResult,
): never {
  const qs = new URLSearchParams({
    success: kind,
    before: r.stockBefore,
    after: r.stockAfter,
  });
  redirect(`/products/${encodeURIComponent(productId)}/stock?${qs}`);
}

function fail(
  productId: string,
  kind: "in" | "out" | "count",
  code: string,
): never {
  const qs = new URLSearchParams({ error: code, form: kind });
  redirect(`/products/${encodeURIComponent(productId)}/stock?${qs}`);
}

export async function addStockAction(productId: string, formData: FormData) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  await requireCommercialWrite(user.storeId, "INVENTORY");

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
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  await requireCommercialWrite(user.storeId, "INVENTORY");

  let result: StockResult;

  try {
    result = await recordStockWaste(prisma, {
      storeId: user.storeId,
      userId: user.id,
      productId,
      quantity: getText(formData, "quantity"),
      operationId: getText(formData, "operationId"),
      reason: getText(formData, "reason"),
      note: getText(formData, "note"),
    });
  } catch (error) {
    if (error instanceof StockError) fail(productId, "out", error.code);
    console.error("Stok çıkarma hatası:", error);
    fail(productId, "out", "SAVE_FAILED");
  }

  done(productId, "out", result);
}

export async function setStockCountAction(
  productId: string,
  formData: FormData,
) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/products");
  await requireCommercialWrite(user.storeId, "INVENTORY");

  let result: StockResult;
  try {
    result = await setStockCount(prisma, {
      storeId: user.storeId,
      userId: user.id,
      productId,
      quantity: getText(formData, "quantity"),
      expectedQuantity: getText(formData, "expectedQuantity"),
      confirmedUnitCost: getText(formData, "confirmedUnitCost"),
      note: getText(formData, "note"),
    });
  } catch (error) {
    if (error instanceof StockError) {
      fail(productId, "count", error.code);
    }
    console.error("Stok sayım düzeltme hatası:", error);
    fail(productId, "count", "SAVE_FAILED");
  }

  done(productId, "count", result);
}
