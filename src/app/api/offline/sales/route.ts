import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { completeSale } from "@/app/(workspace)/sales/actions";
import type { ScopedOfflineSaleRequest } from "@/lib/offline/sale-types";
import { readBoundedJson } from "@/lib/bounded-json";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return NextResponse.json(
      { success: false, error: "unauthorized" },
      { status: 401 },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      storeId: true,
      active: true,
      emailVerified: true,
      authVersion: true,
    },
  });

  if (
    !user ||
    !user.active ||
    !user.emailVerified ||
    user.authVersion !== session.user.authVersion ||
    user.storeId !== session.user.storeId
  ) {
    return NextResponse.json(
      { success: false, error: "unauthorized" },
      { status: 401 },
    );
  }

  const parsed = await readBoundedJson(request, 220_000);
  if (!parsed.ok) {
    return NextResponse.json(
      { success: false, error: parsed.status === 413 ? "request_too_large" : "invalid_json" },
      { status: parsed.status },
    );
  }
  const body = parsed.value as ScopedOfflineSaleRequest;

  if (
    !body ||
    typeof body !== "object" ||
    typeof body.idempotencyKey !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      body.idempotencyKey,
    ) ||
    typeof body.cashSessionId !== "string" ||
    body.cashSessionId.length === 0 ||
    body.cashSessionId.length > 200 ||
    !body.payload ||
    typeof body.payload !== "object"
  ) {
    return NextResponse.json(
      { success: false, error: "invalid_request" },
      { status: 400 },
    );
  }

  if (
    body.storeId !== user.storeId ||
    body.userId !== user.id ||
    typeof body.deviceId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.deviceId)
  ) {
    return NextResponse.json(
      { success: false, error: "offline_scope_mismatch" },
      { status: 403 },
    );
  }

  const payload = body.payload;

  // Offline POS yalnızca nakit ve veresiye satış kabul eder.
  if (
    !["CASH", "CREDIT"].includes(payload.paymentMethod) ||
    payload.paymentSplitsInput !== undefined
  ) {
    return NextResponse.json(
      { success: false, error: "offline_payment_method_not_allowed" },
      { status: 400 },
    );
  }

  if (
    !Array.isArray(payload.items) ||
    typeof payload.paymentMethod !== "string" ||
    typeof payload.discountInput !== "string" ||
    typeof payload.cashReceivedInput !== "string" ||
    (payload.customerId !== undefined &&
      typeof payload.customerId !== "string") ||
    (payload.paymentSplitsInput !== undefined &&
      !Array.isArray(payload.paymentSplitsInput))
  ) {
    return NextResponse.json(
      { success: false, error: "invalid_sale_payload" },
      { status: 400 },
    );
  }

  const snapshot = payload.financialSnapshot;

  const isMoney = (value: unknown): value is string =>
    typeof value === "string" &&
    /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/.test(value);

  if (
    !snapshot ||
    !Array.isArray(snapshot.products) ||
    snapshot.products.length === 0 ||
    snapshot.products.length > 100 ||
    !isMoney(snapshot.subtotal) ||
    !isMoney(snapshot.discountTotal) ||
    !isMoney(snapshot.total) ||
    (snapshot.campaign !== undefined && (!snapshot.campaign ||
      typeof snapshot.campaign.token !== "string" || !snapshot.campaign.token.length ||
      snapshot.campaign.token.length > 100_000)) ||
    snapshot.products.some(
      (item) =>
        !item ||
        typeof item.productId !== "string" ||
        item.productId.length === 0 ||
        item.productId.length > 200 ||
        !isMoney(item.unitPrice) ||
        Number(item.unitPrice) <= 0 ||
        !isMoney(item.vatRate) ||
        Number(item.vatRate) > 100,
    ) ||
    new Set(snapshot.products.map((item) => item.productId)).size !==
      snapshot.products.length
  ) {
    return NextResponse.json(
      { success: false, error: "invalid_financial_snapshot" },
      { status: 400 },
    );
  }

  const result = await completeSale(
    body.idempotencyKey,
    payload.items,
    payload.paymentMethod,
    payload.customerId,
    payload.discountInput,
    payload.cashReceivedInput,
    payload.paymentSplitsInput,
    body.cashSessionId,
    payload.financialSnapshot,
  );

  let status = 200;

  if (!result.success) {
    const retryableCodes = [
      "SALE_SAVE_FAILED",
      "STOCK_CONCURRENT_UPDATE",
      "ACCOUNTING_TRANSITION_IN_PROGRESS",
    ];

    const conflictCodes = [
      "CAMPAIGN_OFFER_INVALID",
      "CAMPAIGN_OFFER_EXPIRED",
      "CAMPAIGN_OFFER_CHANGED",
      "CAMPAIGN_LOSS_APPROVAL_REQUIRED",
      "CUSTOMER_CREDIT_POLICY_BLOCK",
      "CUSTOMER_CREDIT_APPROVAL_REQUIRED",
      "OFFLINE_LEGACY_REVIEW_REQUIRED",
      "SAAS_READ_ONLY",
      "SAAS_MODULE_UNAVAILABLE",
      "OFFLINE_CASH_SESSION_CONFLICT",
      "OFFLINE_FINANCIAL_CONFLICT",
      "CASH_SESSION_REQUIRED",
      "INSUFFICIENT_STOCK",
      "INVALID_PRODUCTS",
      "INVALID_CUSTOMER",
      "PRODUCT_CREDIT_UNSUPPORTED_SALE",
      "CUSTOMER_CREDIT_LIMIT",
      "INVALID_PRICE",
      "MISSING_INVENTORY",
    ];

    if (retryableCodes.includes(result.code ?? "")) {
      status = 503;
    } else if (conflictCodes.includes(result.code ?? "")) {
      status = 409;
    } else {
      status = 400;
    }
  }

  return NextResponse.json(result, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
