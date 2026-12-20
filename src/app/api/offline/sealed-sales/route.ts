import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeSale } from "@/app/(workspace)/sales/actions";
import { openOfflineSale, verifySignedOfflineSale } from "@/lib/offline/server-authorization";
import type { SealedOfflineSale } from "@/lib/offline/authorization-types";
import { consumeRateLimit } from "@/lib/rate-limit";
import { readBoundedJson } from "@/lib/bounded-json";

export async function POST(request: Request) {
  const body = await readBoundedJson(request, 220_000);
  if (!body.ok) return NextResponse.json({ error: body.status === 413 ? "request_too_large" : "invalid_signed_sale" }, { status: body.status });
  let sealed: SealedOfflineSale;
  let sale;
  let grant;
  try {
    sealed = body.value as SealedOfflineSale;
    if (!sealed || typeof sealed.id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sealed.id)) throw new Error("INVALID_OPERATION_ID");
    sale = openOfflineSale(sealed);
    grant = verifySignedOfflineSale(sale);
  } catch {
    return NextResponse.json({ error: "invalid_signed_sale" }, { status: 400 });
  }
  const limit = await consumeRateLimit("offline-sealed-sync", grant.id, 120, 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "rate_limit" }, { status: 429 });
  const fingerprint = createHash("sha256").update(JSON.stringify(sale)).digest("hex");
  const credential = await prisma.offlineCredential.findFirst({
    where: { id: grant.id, storeId: grant.storeId, userId: grant.userId,
      deviceId: grant.deviceId, signingKey: grant.signingKey },
  });
  if (!credential) return NextResponse.json({ error: "invalid_credential" }, { status: 403 });

  await prisma.offlineReceipt.createMany({
    data: { id: sealed.id, storeId: grant.storeId, deviceId: grant.deviceId, userId: grant.userId,
      credentialId: grant.id, fingerprint, envelope: JSON.stringify(sealed),
      createdAt: new Date(sale.createdAt) },
    skipDuplicates: true,
  });
  const receipt = await prisma.offlineReceipt.findFirst({
    where: { id: sealed.id, storeId: grant.storeId, deviceId: grant.deviceId,
      userId: grant.userId, credentialId: grant.id, fingerprint },
  });
  if (!receipt) {
    return NextResponse.json({ error: "operation_id_conflict" }, { status: 409 });
  }
  await prisma.posDevice.updateMany({
    where: { id: grant.deviceId, storeId: grant.storeId },
    data: { lastSeenAt: new Date() },
  });
  await prisma.posDevice.updateMany({
    where: { id: grant.deviceId, storeId: grant.storeId, OR: [
      { lastOfflineAt: null }, { lastOfflineAt: { lt: new Date(sale.createdAt) } },
    ] },
    data: { lastOfflineAt: new Date(sale.createdAt) },
  });
  if (receipt.state === "SYNCED") {
    return NextResponse.json({ success: true, saleId: receipt.saleId });
  }
  if (["REVIEW", "REJECTED"].includes(receipt.state)) {
    return NextResponse.json({ success: false, state: receipt.state,
      code: receipt.reason ?? "MANAGER_REVIEW" }, { status: 409 });
  }
  const payload = sale.request.payload;
  try {
    const result = await completeSale(sealed.id, payload.items, payload.paymentMethod,
      payload.customerId, payload.discountInput, payload.cashReceivedInput,
      payload.paymentSplitsInput, sale.request.cashSessionId, payload.financialSnapshot, sale);
    if (result.success) {
      return NextResponse.json({ success: true, saleId: result.saleId });
    }
    if (["SALE_SAVE_FAILED", "STOCK_CONCURRENT_UPDATE", "ACCOUNTING_TRANSITION_IN_PROGRESS"]
      .includes(result.code ?? "")) return NextResponse.json({ success: false }, { status: 503 });
    await prisma.offlineReceipt.updateMany({
      where: { id: receipt.id, state: "RECEIVED" },
      data: { state: "REVIEW", reason: result.code ?? "SALE_VALIDATION_FAILED" },
    });
    return NextResponse.json({ success: false, code: result.code ?? "SALE_VALIDATION_FAILED" }, { status: 409 });
  } catch (error) {
    const reason = error instanceof Error && error.message.startsWith("OFFLINE_")
      ? error.message : "AUTHORIZATION_REVIEW_REQUIRED";
    await prisma.offlineReceipt.updateMany({
      where: { id: receipt.id, state: "RECEIVED" }, data: { state: "REVIEW", reason },
    });
    return NextResponse.json({ success: false, code: reason }, { status: 409 });
  }
}
