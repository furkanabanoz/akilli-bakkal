
"use server";

import { assertCommercialWrite } from "@/lib/saas/tenant-access";

import { registerProductCreditSale } from "@/lib/product-credit/register-sale";
import { reduceUnpaidProductCreditForReturn } from "@/lib/product-credit/return";
import { saleProfitabilityWarnings } from "@/lib/sale-profitability";
import { creditDecision, creditDueOn } from "@/lib/customer-credit";


import { calculateSaleTotals } from "@/lib/sale-calculator";
import { assertCampaignOfferMatches, calculateCampaignOffer, verifyCampaignOffer } from "@/lib/campaign-offer";
import type { CampaignRule } from "@/lib/campaign-rules";

import { createHash } from "crypto";
import { requireRole, requireUser } from "@/lib/auth-guard";
import { CashSessionError, createCashMovement } from "@/lib/cash";
import { postSaleAccounting } from "@/lib/accounting/sales";
import {
  calculateStockSale,
  calculateReturnCost,
} from "@/lib/accounting/stock-valuation";
import {
  recordValuedSaleStock,
  recordValuedReturnStock,
} from "@/lib/accounting/stock-service";
import { postReturnAccounting } from "@/lib/accounting/returns";
import { assertDocumentHasNoPositionOffset, classifyReturnCredit } from "@/lib/accounting/party-positions";
import { ensureDefaultAccountsInTransaction } from "@/lib/accounting/accounts";
import { requireOperationalAccounting } from "@/lib/accounting/status";
import { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { MAX_STOCK } from "@/lib/stock";
import { prisma } from "@/lib/prisma";
import type { SignedOfflineSale } from "@/lib/offline/authorization-types";
import { requireOfflineSaleActor, lockOfflineSaleAuthorization } from "@/lib/offline/sale-authorization";

type CartItem = {
  productId: string;
  quantity: number;
};

type TenderMethod = "CASH" | "CARD" | "CREDIT";
type PaymentSplitInput = { method: TenderMethod; amount: string };
type PaymentAllocation = { method: TenderMethod; amount: Prisma.Decimal };

type StoredSale = {
  id: string;
  userId: string;
  requestFingerprint: string | null;
  total: Prisma.Decimal;
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  changeDue: Prisma.Decimal;
  items: {
    productId: string;
    vatRate: Prisma.Decimal;
    costAmount: Prisma.Decimal | null;
    productName: string;
    quantity: Prisma.Decimal;
    unit: string;
    unitPrice: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
  }[];
};

type CheckoutResult =
  | {
      success: true;
      creditLimitWarning?: boolean;
      profitabilityWarning?: boolean;
      saleId: string;
      total: string;
      subtotal: string;
      discountTotal: string;
      changeDue: string;
      items: {
        productName: string;
        quantity: string;
        unit: string;
        unitPrice: string;
        lineTotal: string;
      }[];
    }
  | {
      success: false;
      error: string; code?: string;
    };

const MAX_QUANTITY = 10000;
const MAX_AMOUNT = new Prisma.Decimal("9999999999.99");

function formatStoredSale(
  sale: StoredSale,
  userId: string,
  requestFingerprint: string,
): CheckoutResult {
  if (sale.userId !== userId || sale.requestFingerprint !== requestFingerprint) {
    return {
      success: false,
      error: "Bu satış anahtarı farklı bir işlem için kullanılmış.",
    };
  }

  return {
    success: true,
    ...(profitabilityIssues(sale.items).length ? { profitabilityWarning: true } : {}),
    saleId: sale.id,
    total: sale.total.toFixed(2),
    subtotal: sale.subtotal.toFixed(2),
    discountTotal: sale.discountTotal.toFixed(2),
    changeDue: sale.changeDue.toFixed(2),
    items: sale.items.map((item) => ({
      productName: item.productName,
      quantity: item.quantity.toString(),
      unit: item.unit,
      unitPrice: item.unitPrice.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
    })),
  };
}

function profitabilityIssues(items: Pick<StoredSale["items"][number], "productId" | "lineTotal" | "vatRate" | "costAmount">[]) {
  return saleProfitabilityWarnings(items.map(item => ({
    productId: item.productId,
    lineTotal: item.lineTotal.toFixed(2),
    vatRate: item.vatRate.toString(),
    costAmount: item.costAmount?.toFixed(2) ?? null,
  })));
}

function isUniqueConstraintError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

function allocateProportionally(
  amount: Prisma.Decimal,
  balances: { id: string; method: TenderMethod; amount: Prisma.Decimal }[],
) {
  const amountCents = Number(amount.mul(100).toFixed(0));
  const balanceCents = balances.map((balance) => ({
    ...balance,
    cents: Number(balance.amount.mul(100).toFixed(0)),
  }));
  const totalBalanceCents = balanceCents.reduce(
    (sum, balance) => sum + balance.cents,
    0,
  );
  if (
    amountCents <= 0 ||
    !Number.isSafeInteger(amountCents) ||
    totalBalanceCents < amountCents
  ) {
    throw new Error("INVALID_RETURN_ALLOCATION");
  }

  const rows = balanceCents.map((balance) => {
    const exactCents = new Prisma.Decimal(amountCents)
      .mul(balance.cents)
      .div(totalBalanceCents);
    const cents = Number(exactCents.floor().toFixed(0));
    return {
      ...balance,
      cents,
      remainder: exactCents.sub(cents),
    };
  });
  let remainderCents = amountCents - rows.reduce((sum, row) => sum + row.cents, 0);
  const remainderOrder = [...rows].sort(
    (left, right) => {
      if (left.remainder.greaterThan(right.remainder)) return -1;
      if (right.remainder.greaterThan(left.remainder)) return 1;
      return left.method.localeCompare(right.method);
    },
  );
  for (const row of remainderOrder) {
    if (remainderCents === 0) break;
    row.cents += 1;
    remainderCents -= 1;
  }

  return rows
    .filter((row) => row.cents > 0)
    .map((row) => ({
      salePaymentId: row.id,
      method: row.method,
      amount: new Prisma.Decimal((row.cents / 100).toFixed(2)),
    }));
}

export async function completeSale(
  idempotencyKey: string,
  items: CartItem[],
  paymentMethod: TenderMethod | "MIXED",
  customerId?: string,
  discountInput = "0",
  cashReceivedInput = "",
  paymentSplitsInput?: PaymentSplitInput[],
  expectedCashSessionId?: string,
  financialSnapshot?: import("@/lib/offline/sale-types").OfflineSaleFinancialSnapshot,
  signedOfflineSale?: SignedOfflineSale,
  approveCreditLimit?: boolean,
  campaignToken?: string,
  approveCampaignLoss?: boolean,
): Promise<CheckoutResult> {
  const user = signedOfflineSale
    ? await requireOfflineSaleActor(signedOfflineSale)
    : await requireUser();
  if (signedOfflineSale) {
    const request = signedOfflineSale.request;
    const payload = request.payload;
    if (JSON.stringify([idempotencyKey, items, paymentMethod, customerId, discountInput,
      cashReceivedInput, paymentSplitsInput, expectedCashSessionId, financialSnapshot]) !==
      JSON.stringify([request.idempotencyKey, payload.items, payload.paymentMethod,
        payload.customerId, payload.discountInput, payload.cashReceivedInput,
        payload.paymentSplitsInput, request.cashSessionId, payload.financialSnapshot])) {
      return { success: false, code: "OFFLINE_SIGNATURE_MISMATCH", error: "İmzalanan satış değiştirilemez." };
    }
  }
  if (
    typeof idempotencyKey !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      idempotencyKey,
    )
  ) {
    return { success: false, error: "Satış isteği geçersiz. Tekrar deneyin." };
  }

  if (!["CASH", "CARD", "CREDIT", "MIXED"].includes(paymentMethod)) {
    return { success: false, error: "Ödeme yöntemi geçersiz." };
  }
  const discountAmount = parseAmount(discountInput, true);
  if (!discountAmount) {
    return { success: false, error: "İndirim tutarı geçersiz." };
  }
  let requestedSplits: PaymentAllocation[] | null = null;
  if (paymentMethod === "MIXED") {
    if (
      !Array.isArray(paymentSplitsInput) ||
      paymentSplitsInput.length < 2 ||
      paymentSplitsInput.length > 3
    ) {
      return { success: false, error: "Çoklu ödeme dağılımı geçersiz." };
    }
    const seenMethods = new Set<TenderMethod>();
    requestedSplits = [];
    for (const split of paymentSplitsInput) {
      if (
        !split ||
        !["CASH", "CARD", "CREDIT"].includes(split.method) ||
        seenMethods.has(split.method)
      ) {
        return { success: false, error: "Ödeme dağılımında tekrar veya geçersiz yöntem var." };
      }
      seenMethods.add(split.method);
      const amount = parseAmount(split.amount, true);
      if (!amount) {
        return { success: false, error: "Ödeme tutarlarından biri geçersiz." };
      }
      if (amount.greaterThan(0)) {
        requestedSplits.push({ method: split.method, amount });
      }
    }
    if (requestedSplits.length < 2) {
      return { success: false, error: "En az iki ödeme yöntemi için tutar girin." };
    }
  } else if (paymentSplitsInput !== undefined) {
    return { success: false, error: "Ödeme dağılımı geçersiz." };
  }

  const hasCreditPayment =
    paymentMethod === "CREDIT" ||
    (paymentMethod === "MIXED" &&
      requestedSplits?.some(
        (split) => split.method === "CREDIT" && split.amount.greaterThan(0),
      ) === true);
  const hasCashPayment =
    paymentMethod === "CASH" ||
    (paymentMethod === "MIXED" &&
      requestedSplits?.some(
        (split) => split.method === "CASH" && split.amount.greaterThan(0),
      ) === true);
  if (
    (hasCreditPayment &&
      (typeof customerId !== "string" ||
        customerId.length === 0 ||
        customerId.length > 200)) ||
    (!hasCreditPayment && customerId !== undefined)
  ) {
    return {
      success: false,
      error: "Veresiye satışı için geçerli bir müşteri seçin.",
    };
  }
  const cashReceived = hasCashPayment
    ? parseAmount(cashReceivedInput, true)
    : null;
  if (hasCashPayment && !cashReceived) {
    return { success: false, error: "Alınan nakit tutarını girin." };
  }

  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    return { success: false, error: "Sepet boş veya geçersiz." };
  }

  const quantities = new Map<string, number>();

  for (const item of items) {
    if (
      !item ||
      typeof item.productId !== "string" ||
      item.productId.length === 0 ||
      item.productId.length > 200 ||
      typeof item.quantity !== "number" ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > MAX_QUANTITY ||
      Math.round(item.quantity * 1000) !== item.quantity * 1000
    ) {
      return { success: false, error: "Sepette geçersiz ürün veya miktar var." };
    }

    const newQuantity = (quantities.get(item.productId) ?? 0) + item.quantity;

    if (
      !Number.isFinite(newQuantity) ||
      newQuantity > MAX_QUANTITY ||
      Math.round(newQuantity * 1000) !== newQuantity * 1000
    ) {
      return { success: false, error: "Ürün miktarı izin verilen sınırı aşıyor." };
    }

    quantities.set(item.productId, newQuantity);
  }

  if (expectedCashSessionId !== undefined) campaignToken = financialSnapshot?.campaign?.token;
  if ((financialSnapshot?.campaign && !campaignToken) || (campaignToken !== undefined && (typeof campaignToken !== "string" ||
      campaignToken.length > 100_000 || !financialSnapshot))) {
    return { success: false, code: "CAMPAIGN_OFFER_INVALID", error: "Kampanya teklifi bu satışta kullanılamaz." };
  }
  const requestFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        items: [...quantities.entries()]
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([productId, quantity]) => [
            productId,
            new Prisma.Decimal(quantity).toFixed(3),
          ]),
        paymentMethod,
        customerId: customerId ?? null,
        discount: discountAmount.toFixed(2),
        ...(campaignToken !== undefined ? { campaignToken } : {}),
        ...(approveCampaignLoss === true ? { approveCampaignLoss: true } : {}),
        cashReceived: cashReceived?.toFixed(2) ?? null,
        ...(approveCreditLimit === true ? { approveCreditLimit: true } : {}),
        ...(expectedCashSessionId === undefined && financialSnapshot
          ? { draftPrices: [...financialSnapshot.products].sort((a, b) => a.productId.localeCompare(b.productId))
              .map((item) => [item.productId, new Prisma.Decimal(item.unitPrice).toFixed(2), new Prisma.Decimal(item.vatRate).toFixed(2)]) }
          : {}),
        ...(expectedCashSessionId !== undefined && financialSnapshot
          ? {
              offline: {
                cashSessionId: expectedCashSessionId,
                products: [...financialSnapshot.products]
                  .sort((a, b) => a.productId.localeCompare(b.productId))
                  .map((item) => [
                    item.productId,
                    new Prisma.Decimal(item.unitPrice).toFixed(2),
                    new Prisma.Decimal(item.vatRate).toFixed(2),
                  ]),
                subtotal: new Prisma.Decimal(financialSnapshot.subtotal).toFixed(2),
                discountTotal: new Prisma.Decimal(financialSnapshot.discountTotal).toFixed(2),
                total: new Prisma.Decimal(financialSnapshot.total).toFixed(2),
              },
            }
          : {}),

        ...(requestedSplits
          ? {
              payments: requestedSplits
                .map((split) => [split.method, split.amount.toFixed(2)])
                .sort(([left], [right]) =>
                  String(left).localeCompare(String(right)),
                ),
            }
          : {}),
      }),
    )
    .digest("hex");

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existingSale = await tx.sale.findUnique({
        where: {
          storeId_idempotencyKey: {
            storeId: user.storeId,
            idempotencyKey,
          },
        },
        select: {
          id: true,
          userId: true,
          requestFingerprint: true,
          total: true,
          subtotal: true,
          discountTotal: true,
          changeDue: true,
          items: {
            select: {
              productName: true,
              productId: true,
              vatRate: true,
              costAmount: true,
              quantity: true,
              unit: true,
              unitPrice: true,
              lineTotal: true,
            },
          },
        },
      });
      if (existingSale) {
        return formatStoredSale(existingSale, user.id, requestFingerprint);
      }

      const accounting = await requireOperationalAccounting(tx, user.storeId);
      await assertCommercialWrite(tx, user.storeId, "POS");
      if (signedOfflineSale) await lockOfflineSaleAuthorization(tx, signedOfflineSale);
      await ensureDefaultAccountsInTransaction(tx, user.storeId);

      // Her satış yöntemi için açık kasa oturumunu doğrula ve kilitle.
      const openSessions = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id"
        FROM "CashSession"
        WHERE "storeId" = ${user.storeId}
          AND "closedAt" IS NULL
        FOR UPDATE
      `;

      if (openSessions.length !== 1) {
        throw new CashSessionError();
      }

      if (
        expectedCashSessionId !== undefined &&
        openSessions[0].id !== expectedCashSessionId
      ) {
        throw new Error("OFFLINE_CASH_SESSION_CONFLICT");
      }

      const products = await tx.product.findMany({
        where: {
          storeId: user.storeId,
          active: true,
          id: { in: [...quantities.keys()] },
        },
        include: { inventory: true },
      });

      if (products.length !== quantities.size) {
        throw new Error("INVALID_PRODUCTS");
      }

      if (expectedCashSessionId !== undefined || financialSnapshot !== undefined) {
        if (
          !financialSnapshot ||
          !Array.isArray(financialSnapshot.products) ||
          financialSnapshot.products.length !== products.length
        ) {
          throw new Error(expectedCashSessionId === undefined ? "SALE_PRICE_CHANGED" : "OFFLINE_FINANCIAL_CONFLICT");
        }

        for (const product of products) {
          const snapshot = financialSnapshot.products.find(
            (item) => item?.productId === product.id,
          );

          if (
            !snapshot ||
            typeof snapshot.unitPrice !== "string" ||
            typeof snapshot.vatRate !== "string" ||
            !product.salePrice.equals(snapshot.unitPrice) ||
            !product.vatRate.equals(snapshot.vatRate)
          ) {
            throw new Error(expectedCashSessionId === undefined ? "SALE_PRICE_CHANGED" : "OFFLINE_FINANCIAL_CONFLICT");
          }
        }
      }

      const customer =
        hasCreditPayment
          ? await tx.customer.findFirst({
              where: {
                id: customerId,
                storeId: user.storeId,
                active: true,
              },
              select: { id: true },
            })
          : null;
      if (hasCreditPayment && !customer) {
        throw new Error("INVALID_CUSTOMER");
      }

      const saleItems = [];
      let subtotal = new Prisma.Decimal(0);

      for (const product of products) {
        const quantity = quantities.get(product.id)!;

        if (product.unit === "PIECE" && !Number.isInteger(quantity)) {
          throw new Error("INVALID_UNIT_QUANTITY");
        }

        if (!product.inventory) {
          throw new Error("MISSING_INVENTORY");
        }

        const quantityDecimal = new Prisma.Decimal(quantity);

        if (product.inventory.quantity.lessThan(quantityDecimal)) {
          throw new Error("INSUFFICIENT_STOCK");
        }

        if (
          product.purchasePrice.lessThan(0) ||
          product.salePrice.lessThanOrEqualTo(0) ||
          product.vatRate.lessThan(0) ||
          product.vatRate.greaterThan(100)
        ) {
          throw new Error("INVALID_PRICE");
        }

        const lineTotal = product.salePrice
          .mul(quantityDecimal)
          .toDecimalPlaces(2);

        subtotal = subtotal.add(lineTotal);

        if (subtotal.greaterThan(MAX_AMOUNT)) {
          throw new Error("SALE_TOTAL_TOO_LARGE");
        }

        const inventory = product.inventory;

        if (inventory.storeId !== user.storeId) {
          throw new Error("INVALID_PRODUCTS");
        }

        if (
          (inventory.averageCost === null) !==
          (inventory.inventoryValue === null)
        ) {
          throw new Error("STOCK_VALUE_MISMATCH");
        }

        if (
          accounting.accountingStatus === "ACTIVE" &&
          inventory.inventoryValue === null
        ) {
          throw new Error("STOCK_OPENING_VALUATION_REQUIRED");
        }

        const valuation = inventory.inventoryValue !== null
          ? calculateStockSale({
              currentQuantity: inventory.quantity,
              currentValue: inventory.inventoryValue,
              saleQuantity: quantityDecimal,
            })
          : null;

        saleItems.push({
          productId: product.id,
          productName: product.name,
          unit: product.unit,
          vatRate: product.vatRate,
          quantity: quantityDecimal,
          unitPrice: product.salePrice,
          unitCost: valuation?.unitCost ?? product.purchasePrice,
          costAmount: valuation?.costAmount ?? null,
          lineTotal,
          discountAmount: new Prisma.Decimal(0),
        });
      }

      const campaignTotals = campaignToken === undefined ? null : await (async () => {
        await tx.$queryRaw`SELECT id FROM "Store" WHERE id = ${user.storeId} FOR NO KEY UPDATE`;
        const now = new Date();
        const offer = verifyCampaignOffer(campaignToken, user.storeId, user.id, now.getTime());
        const campaigns = await tx.campaign.findMany({ where: {
          storeId: user.storeId, active: true, startsAt: { lte: now }, endsAt: { gt: now },
        }, take: 1000 });
        if (campaigns.length === 1000) throw new Error("CAMPAIGN_OFFER_CHANGED");
        const rules = campaigns.map(item => ({
          ...item, startsAt: item.startsAt.toISOString(), endsAt: item.endsAt.toISOString(),
          minimumQuantity: item.minimumQuantity.toString(),
          maximumDiscount: item.maximumDiscount?.toString() ?? null, value: item.value.toString(),
        })) as CampaignRule[];
        assertCampaignOfferMatches(offer, {
          rules, discountInput: discountAmount.toFixed(2),
          lines: products.map(product => ({
            productId: product.id, categoryId: product.categoryId, unit: product.unit,
            unitPrice: product.salePrice.toString(), quantity: String(quantities.get(product.id)!),
          })),
        });
        const totals = calculateCampaignOffer(offer, now);
        if (financialSnapshot?.campaign) {
          const expected = totals.applied.map(({ productId, discount }) => ({ productId, discount }));
          if (JSON.stringify(expected) !== JSON.stringify(financialSnapshot.campaign.discounts)) {
            throw new Error("OFFLINE_FINANCIAL_CONFLICT");
          }
        }
        return totals;
      })();
      const calculated = campaignTotals ?? calculateSaleTotals(
        saleItems.map(item => ({
          productId: item.productId,
          unitPrice: item.unitPrice.toString(),
          quantity: item.quantity.toString(),
        })),
        discountAmount.toFixed(2),
      );

      subtotal = new Prisma.Decimal(calculated.subtotal);

      const calculatedLines = new Map(
        calculated.lines.map(line => [line.productId, line]),
      );

      for (const item of saleItems) {
        const line = calculatedLines.get(item.productId)!;
        item.lineTotal = new Prisma.Decimal(line.lineTotal);
        item.discountAmount = new Prisma.Decimal(line.discountAmount);
      }

      const total = new Prisma.Decimal(calculated.total);
      const effectiveDiscount = new Prisma.Decimal(calculated.discountTotal);
      const needsCampaignApproval = Boolean(campaignTotals?.applied.length &&
        profitabilityIssues(saleItems).some(issue => issue.reason === "BELOW_COST"));
      if (needsCampaignApproval && !(approveCampaignLoss === true && !signedOfflineSale &&
          expectedCashSessionId === undefined && (user.role === "OWNER" || user.role === "MANAGER"))) {
        throw new Error("CAMPAIGN_LOSS_APPROVAL_REQUIRED");
      }

      if (financialSnapshot) {
        if (
          typeof financialSnapshot.subtotal !== "string" ||
          typeof financialSnapshot.discountTotal !== "string" ||
          typeof financialSnapshot.total !== "string" ||
          !subtotal.equals(financialSnapshot.subtotal) ||
          !effectiveDiscount.equals(financialSnapshot.discountTotal) ||
          !total.equals(financialSnapshot.total)
        ) {
          throw new Error(expectedCashSessionId === undefined ? "SALE_PRICE_CHANGED" : "OFFLINE_FINANCIAL_CONFLICT");
        }
      }

      const paymentAllocations =
        requestedSplits ??
        (paymentMethod === "MIXED"
          ? []
          : [{ method: paymentMethod, amount: total }]);
      const allocatedTotal = paymentAllocations.reduce(
        (sum, split) => sum.add(split.amount),
        new Prisma.Decimal(0),
      );
      if (
        paymentAllocations.some(
          (split) =>
            split.amount.lessThan(0) ||
            (total.greaterThan(0) && split.amount.isZero()),
        ) ||
        !allocatedTotal.equals(total)
      ) {
        throw new Error("PAYMENT_TOTAL_MISMATCH");
      }
      const cashAmount = paymentAllocations
        .filter((split) => split.method === "CASH")
        .reduce((sum, split) => sum.add(split.amount), new Prisma.Decimal(0));
      const creditAmount = paymentAllocations
        .filter((split) => split.method === "CREDIT")
        .reduce((sum, split) => sum.add(split.amount), new Prisma.Decimal(0));
      if (cashAmount.greaterThan(0) && !cashReceived) {
        throw new Error("CASH_RECEIVED_REQUIRED");
      }
      if (cashAmount.isZero() && cashReceived &&
          !(paymentMethod === "CASH" && total.isZero() && cashReceived.isZero())) {
        throw new Error("UNEXPECTED_CASH_RECEIVED");
      }
      if (cashReceived && cashReceived.lessThan(cashAmount)) {
        throw new Error("INSUFFICIENT_CASH");
      }
      const changeDue =
        cashReceived
          ? cashReceived.sub(cashAmount)
          : new Prisma.Decimal(0);

      const sale = await tx.sale.create({
        data: {
          storeId: user.storeId,
          userId: user.id,
          customerId: creditAmount.greaterThan(0) ? customer?.id ?? null : null,
          paymentMethod:
            paymentAllocations.length > 1 ? "MIXED" : paymentMethod,
          total,
          subtotal,
          discountTotal: effectiveDiscount,
          cashReceived,
          changeDue,
          idempotencyKey,
          requestFingerprint,
          payments: {
            create: paymentAllocations.map((split) => ({
              storeId: user.storeId,
              method: split.method,
              amount: split.amount,
            })),
          },
          items: {
            create: saleItems,
          },
        },
      });

      for (const item of saleItems) {
        if (item.costAmount !== null) {
          const valuation = await recordValuedSaleStock(tx, {
            storeId: user.storeId,
            userId: user.id,
            productId: item.productId,
            saleId: sale.id,
            quantity: item.quantity,
            note: `Satis: ${sale.id}`,
          });

          if (
            !valuation.costAmount.eq(item.costAmount) ||
            !valuation.unitCost.eq(item.unitCost)
          ) {
            throw new Error("STOCK_COST_MISMATCH");
          }

          continue;
        }

        const updated = await tx.inventory.updateMany({
          where: {
            productId: item.productId,
            storeId: user.storeId,
            quantity: { gte: item.quantity },
            averageCost: null,
            inventoryValue: null,
          },
          data: {
            quantity: { decrement: item.quantity },
          },
        });

        if (updated.count !== 1) {
          throw new Error("INSUFFICIENT_STOCK");
        }

        const inventory = await tx.inventory.findFirst({
          where: {
            productId: item.productId,
            storeId: user.storeId,
          },
          select: { quantity: true },
        });

        if (!inventory) {
          throw new Error("MISSING_INVENTORY");
        }

        const stockAfter = inventory.quantity;
        const stockBefore = stockAfter.add(item.quantity);

        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            storeId: user.storeId,
            userId: user.id,
            saleId: sale.id,
            type: "SALE",
            quantityChange: item.quantity.negated(),
            stockBefore,
            stockAfter,
            note: `Satış: ${sale.id}`,
          },
        });
      }

      const cardPayment = paymentAllocations.find((payment) => payment.method === "CARD");
      if (cardPayment) await tx.auditEvent.create({ data: {
        storeId: user.storeId, actorUserId: user.id, action: "SALE_EXTERNAL_CARD_RECORDED",
        details: JSON.stringify({ saleId: sale.id, amount: cardPayment.amount.toFixed(2), mode: "MANUAL_UNVERIFIED" }),
      } });
      let creditLimitWarning = false;
      const profitabilityWarnings = profitabilityIssues(saleItems);
      if (discountAmount.gt(0)) await tx.auditEvent.create({ data: {
        storeId: user.storeId, actorUserId: user.id, action: "SALE_MANUAL_DISCOUNT",
        details: JSON.stringify({ saleId: sale.id, amount: discountAmount.toFixed(2) }),
      } });
      if (campaignTotals?.applied.length) {
        await tx.auditEvent.create({ data: {
          storeId: user.storeId, actorUserId: user.id, action: "SALE_CAMPAIGN_APPLIED",
          details: JSON.stringify({ saleId: sale.id, applied: campaignTotals.applied }),
        } });
      }
      if (needsCampaignApproval) {
        await tx.auditEvent.create({ data: {
          storeId: user.storeId, actorUserId: user.id, action: "CAMPAIGN_LOSS_APPROVED",
          details: JSON.stringify({ saleId: sale.id }),
        } });
      }
      if (profitabilityWarnings.length > 0) {
        await tx.auditEvent.create({ data: {
          storeId: user.storeId, actorUserId: user.id, action: "SALE_PROFITABILITY_WARNING",
          details: JSON.stringify({ saleId: sale.id, warnings: profitabilityWarnings }),
        } });
      }
      if (customer && creditAmount.greaterThan(0)) {
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customer.id} AND "storeId" = ${user.storeId} FOR UPDATE`;
        const terms = await tx.customer.findFirst({
          where: { id: customer.id, storeId: user.storeId, active: true },
          select: { balance: true, creditLimit: true, creditPolicy: true, paymentTermDays: true, productCreditEnabled: true },
        });
        if (!terms) throw new Error("INVALID_CUSTOMER");
        if (terms.productCreditEnabled) {
          if (paymentMethod !== "CREDIT" || !creditAmount.eq(total) || signedOfflineSale || expectedCashSessionId !== undefined || terms.balance.lt(0)) {
            throw new Error("PRODUCT_CREDIT_UNSUPPORTED_SALE");
          }
          await registerProductCreditSale(tx, user.storeId, customer.id, sale.id);
        }
        const decision = creditDecision(terms.balance.toString(), creditAmount.toString(), terms.creditLimit?.toString() ?? null, terms.creditPolicy,
          approveCreditLimit === true && !signedOfflineSale && expectedCashSessionId === undefined && (user.role === "OWNER" || user.role === "MANAGER"));
        if (decision === "BLOCK") throw new Error("CUSTOMER_CREDIT_POLICY_BLOCK");
        if (decision === "APPROVAL_REQUIRED") throw new Error("CUSTOMER_CREDIT_APPROVAL_REQUIRED");
        creditLimitWarning = decision === "WARN";
        if (decision === "APPROVED" || decision === "WARN") {
          await tx.auditEvent.create({ data: {
            storeId: user.storeId, actorUserId: user.id, action: `CREDIT_LIMIT_${decision}`,
            details: JSON.stringify({ saleId: sale.id, customerId: customer.id, amount: creditAmount.toFixed(2) }),
          } });
        }
        const updated = await tx.customer.updateMany({
          where: {
            id: customer.id,
            storeId: user.storeId,
            active: true,
            balance: { lte: MAX_AMOUNT.minus(creditAmount) },
          },
          data: { balance: { increment: creditAmount } },
        });
        if (updated.count !== 1) {
          throw new Error("CUSTOMER_CREDIT_LIMIT");
        }

        const customerBalance = await tx.customer.findFirst({
          where: { id: customer.id, storeId: user.storeId },
          select: { balance: true },
        });
        if (!customerBalance) {
          throw new Error("INVALID_CUSTOMER");
        }

        await tx.customerLedgerEntry.create({
          data: {
            storeId: user.storeId,
            customerId: customer.id,
            saleId: sale.id,
            userId: user.id,
            type: "CREDIT_SALE",
            dueOn: creditDueOn(sale.createdAt, terms.paymentTermDays),
            amount: creditAmount,
            balanceAfter: customerBalance.balance,
            method: "CREDIT",
            note: `Veresiye satış ${sale.id}`,
          },
        });
      }

      for (const split of paymentAllocations) {
        if (split.method === "CREDIT" || split.amount.isZero()) continue;
        await createCashMovement(tx, {
          storeId: user.storeId,
          userId: user.id,
          type: "SALE",
          method: split.method,
          amount: split.amount,
          saleId: sale.id,
          note: `Satış ${sale.id}`,
        });
      }

      await postSaleAccounting(tx, {
        storeId: user.storeId,
        userId: user.id,
        saleId: sale.id,
        entryDate: sale.createdAt,
        total,
        items: saleItems,
        payments: paymentAllocations,
      });

      if (signedOfflineSale) {
        await tx.offlineReceipt.update({
          where: { id: idempotencyKey },
          data: { state: "SYNCED", saleId: sale.id, reason: null },
        });
        await tx.posDevice.update({
          where: { id: signedOfflineSale.request.deviceId },
          data: { lastSeenAt: new Date() },
        });
        await tx.posDevice.updateMany({
          where: { id: signedOfflineSale.request.deviceId, OR: [
            { lastOfflineAt: null }, { lastOfflineAt: { lt: new Date(signedOfflineSale.createdAt) } },
          ] },
          data: { lastOfflineAt: new Date(signedOfflineSale.createdAt) },
        });
      }

      return {
        success: true as const,
        ...(creditLimitWarning ? { creditLimitWarning } : {}),
        ...(profitabilityWarnings.length ? { profitabilityWarning: true } : {}),
        saleId: sale.id,
        total: total.toFixed(2),
        subtotal: subtotal.toFixed(2),
        discountTotal: effectiveDiscount.toFixed(2),
        changeDue: changeDue.toFixed(2),
        items: saleItems.map((item) => ({
          productName: item.productName,
          quantity: item.quantity.toString(),
          unit: item.unit,
          unitPrice: item.unitPrice.toFixed(2),
          lineTotal: item.lineTotal.toFixed(2),
        })),
      };
    });

    return result;
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const existingSale = await prisma.sale.findUnique({
        where: {
          storeId_idempotencyKey: {
            storeId: user.storeId,
            idempotencyKey,
          },
        },
        select: {
          id: true,
          userId: true,
          requestFingerprint: true,
          total: true,
          subtotal: true,
          discountTotal: true,
          changeDue: true,
          items: {
            select: {
              productName: true,
              productId: true,
              vatRate: true,
              costAmount: true,
              quantity: true,
              unit: true,
              unitPrice: true,
              lineTotal: true,
            },
          },
        },
      });
      if (existingSale) {
        return formatStoredSale(existingSale, user.id, requestFingerprint);
      }
    }

    if (error instanceof Error) {
      const errors: Record<string, string> = {
        CAMPAIGN_LOSS_APPROVAL_REQUIRED: "Kampanyalı satış maliyetin altında. Online yetkili onayı gerekiyor.",
        CAMPAIGN_OFFER_INVALID: "Kampanya teklifi geçersiz. Tekrar hesaplayın.",
        CAMPAIGN_OFFER_EXPIRED: "Kampanya teklifinin süresi doldu. Tekrar hesaplayın.",
        CAMPAIGN_OFFER_CHANGED: "Kampanya veya sepet değişti. Tekrar hesaplayın.",
        OFFLINE_DEVICE_REVOKED: "Cihazın offline yetkisi kaldırılmış. Yönetici incelemesi gerekli.",
        OFFLINE_STAFF_NOT_AUTHORIZED: "Personelin offline yetkisi doğrulanamadı. Yönetici incelemesi gerekli.",
        OFFLINE_AUTHORIZATION_EXPIRED: "Offline yetki süresi dolmuş. Yönetici incelemesi gerekli.",
        SAAS_READ_ONLY: "Yeni satış için etkin abonelik gerekiyor. Var olan satış kayıtları korunur.",
        SAAS_MODULE_UNAVAILABLE: "Satış noktası mevcut paket kapsamında değil.",
        ACCOUNTING_TRANSITION_IN_PROGRESS: "Muhasebe geçişi devam ediyor. Satış işlemleri geçici olarak durduruldu. Mağaza yöneticinize başvurun.",
        INVALID_PRODUCTS: "Sepetteki bir ürün artık satışta değil.",
        MISSING_INVENTORY: "Bir ürünün stok kaydı bulunamadı.",
        INSUFFICIENT_STOCK: "Stok miktarı yetersiz. Ürünleri kontrol edin.",
        INVALID_UNIT_QUANTITY: "Adet olarak satılan ürünlerde küsuratlı miktar kullanılamaz.",
        INVALID_PRICE: "Ürünün fiyat veya KDV bilgisi geçersiz.",
        STOCK_COST_MISMATCH: "Stok maliyeti uyuşmadığı için satış iptal edildi.",
        STOCK_VALUE_MISMATCH: "Ürünün finansal stok bilgileri tutarsız. Yöneticiye başvurun.",
        STOCK_CONCURRENT_UPDATE: "Stok bilgileri değişti. Satışı tekrar deneyin.",
        STOCK_OPENING_VALUATION_REQUIRED: "Ürünün açılış stok değerlemesi tamamlanmalıdır.",
        INVALID_ACCOUNTING_SALE_COST: "Satış maliyeti doğrulanamadı.",
        SALE_TOTAL_TOO_LARGE: "Satış tutarı izin verilen üst sınırı aşıyor.",
        DISCOUNT_EXCEEDS_TOTAL: "İndirim satış ara toplamını aşamaz.",
        DISCOUNT_ALLOCATION_FAILED: "İndirim kalemlere dağıtılamadı.",
        INSUFFICIENT_CASH: "Alınan nakit satış toplamından az olamaz.",
        INVALID_CUSTOMER: "Müşteri bulunamadı veya artık veresiye satışa uygun değil.",
        PRODUCT_CREDIT_UNSUPPORTED_SALE: "Ürün veresiye kaydı yalnızca çevrimiçi tam veresiye satışta ve uygun müşteri bakiyesiyle oluşturulabilir. Yöneticiye başvurun.",
        CUSTOMER_CREDIT_LIMIT: "Müşteri bakiyesi izin verilen üst sınırı aşıyor.",
        CUSTOMER_CREDIT_POLICY_BLOCK: "Müşteri veresiye limiti aşıldı.",
        CUSTOMER_CREDIT_APPROVAL_REQUIRED: "Limit aşımı için yetkili kullanıcı onayı gerekiyor.",
        CASH_SESSION_REQUIRED: "Satış almadan önce kasa oturumu açın.",
        OFFLINE_FINANCIAL_CONFLICT: "Offline satışın fiyat, KDV veya toplam tutarı uyuşmuyor. Yönetici incelemesi gerekli.",
        SALE_PRICE_CHANGED: "Sepetin fiyat, KDV veya toplamı değişmiş. Güncel fiyatları uygulayıp tekrar kontrol edin.",
        OFFLINE_CASH_SESSION_CONFLICT: "Offline satışın kasa oturumu değişmiş. İşlem güvenlik nedeniyle aktarılmadı.",
        PAYMENT_TOTAL_MISMATCH: "Ödeme tutarlarının toplamı satış tutarıyla eşleşmiyor.",
        CASH_RECEIVED_REQUIRED: "Nakit ödeme için alınan tutarı girin.",
        UNEXPECTED_CASH_RECEIVED: "Nakit seçilmediği için alınan nakit tutarı geçersiz.",
      };

      if (errors[error.message]) {
        return {
          success: false,
          error: errors[error.message],
          code: error.message,
        };
      }
    }

    console.error("Satış kaydetme hatası.", { name: error instanceof Error ? error.name : "Unknown" });

    return {
      success: false,
      error: "Satış kaydedilemedi. Lütfen tekrar deneyin.",
      code: "SALE_SAVE_FAILED",
    };
  }
}

    function parseAmount(value: string, allowZero = false) {
      const normalized = value.trim().replace(",", ".");
      if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(normalized)) return null;
      const amount = new Prisma.Decimal(normalized);
      return amount.lte(MAX_AMOUNT) && (allowZero || amount.greaterThan(0))
        ? amount
        : null;
    }

    function parseReturnQuantity(value: FormDataEntryValue | null) {
      if (typeof value !== "string") return null;
      const normalized = value.trim().replace(",", ".");
      if (!/^(0|[1-9]\d{0,8})(\.\d{1,3})?$/.test(normalized)) return null;
      const quantity = new Prisma.Decimal(normalized);
      return quantity.lte(MAX_QUANTITY) ? quantity : null;
    }

    async function reverseSale(
      formData: FormData,
      user: Awaited<ReturnType<typeof requireUser>>,
      type: "RETURN" | "CANCELLATION",
    ) {
      const saleIdValue = formData.get("saleId");
      const saleId = typeof saleIdValue === "string" ? saleIdValue : "";
      const versionValue = formData.get("returnVersion");
      const returnVersion = typeof versionValue === "string" && /^(0|[1-9]\d{0,9})$/.test(versionValue)
        ? Number(versionValue)
        : NaN;
      const pageValue = formData.get("page");
      const pageSuffix =
        typeof pageValue === "string" && /^[1-9]\d{0,5}$/.test(pageValue)
          ? `&page=${pageValue}`
          : "";
      const noteValue = formData.get("note");
      const note = typeof noteValue === "string" ? noteValue.trim().slice(0, 300) : "";
      if (
        !saleId ||
        saleId.length > 200 ||
        !Number.isInteger(returnVersion) || returnVersion >= 2_147_483_647 ||
        (type === "CANCELLATION" && note.length < 3)
      ) {
        redirect("/sales/history?error=validation");
      }

      const itemIds = formData
        .getAll("saleItemId")
        .filter((value): value is string => typeof value === "string");
      if (itemIds.length === 0 || itemIds.length > 100 || new Set(itemIds).size !== itemIds.length) {
        redirect("/sales/history?error=items");
      }

      const requestedItems = new Map<string, Prisma.Decimal>();
      if (type === "RETURN") {
        for (const itemId of itemIds) {
          if (!itemId || itemId.length > 200) redirect("/sales/history?error=items");
          const quantity = parseReturnQuantity(formData.get(`quantity_${itemId}`));
          if (!quantity) redirect("/sales/history?error=quantity");
          if (quantity.greaterThan(0)) requestedItems.set(itemId, quantity);
        }
        if (requestedItems.size === 0) redirect("/sales/history?error=items");
      }

      let returnId: string;
      try {
        returnId = await prisma.$transaction(async (tx) => {
          await requireOperationalAccounting(tx, user.storeId);
          await assertDocumentHasNoPositionOffset(tx, user.storeId, saleId, "CUSTOMER");
          await ensureDefaultAccountsInTransaction(tx, user.storeId);

          const locked = await tx.sale.updateMany({
            where: {
              id: saleId,
              storeId: user.storeId,
              returnVersion,
              status: { in: ["COMPLETED", "PARTIALLY_RETURNED"] },
            },
            data: { returnVersion: { increment: 1 } },
          });
          if (locked.count !== 1) throw new Error("SALE_NOT_RETURNABLE");

          const sale = await tx.sale.findFirst({
            where: { id: saleId, storeId: user.storeId },
            include: {
              items: true,
              payments: true,
              returns: { include: { items: true, payments: true } },
            },
          });
          if (!sale) throw new Error("SALE_NOT_FOUND");

          const returnItems: {
            saleItemId: string;
            productId: string;
            productName: string;
            quantity: Prisma.Decimal;
            lineTotal: Prisma.Decimal;
            costAmount: Prisma.Decimal | null;
          }[] = [];
          let total = new Prisma.Decimal(0);
          for (const saleItem of sale.items) {
            const alreadyReturned = sale.returns
              .flatMap((saleReturn) => saleReturn.items)
              .filter((item) => item.saleItemId === saleItem.id);
            const returnedQuantity = alreadyReturned.reduce(
              (sum, item) => sum.add(item.quantity),
              new Prisma.Decimal(0),
            );
            const returnedValue = alreadyReturned.reduce(
              (sum, item) => sum.add(item.lineTotal),
              new Prisma.Decimal(0),
            );
            const remainingQuantity = saleItem.quantity.sub(returnedQuantity);
            if (remainingQuantity.lessThanOrEqualTo(0)) continue;
            const quantity =
              type === "CANCELLATION"
                ? remainingQuantity
                : requestedItems.get(saleItem.id) ?? new Prisma.Decimal(0);
            if (quantity.isZero()) continue;
            if (quantity.greaterThan(remainingQuantity)) {
              throw new Error("RETURN_QUANTITY_EXCEEDED");
            }
            if (saleItem.unit === "PIECE" && !quantity.isInteger()) {
              throw new Error("INVALID_UNIT_QUANTITY");
            }
            const remainingValue = saleItem.lineTotal.sub(returnedValue);
            const lineTotal = quantity.equals(remainingQuantity)
              ? remainingValue
              : Prisma.Decimal.min(
                  saleItem.lineTotal
                    .mul(quantity)
                    .div(saleItem.quantity)
                    .toDecimalPlaces(2),
                  remainingValue,
                );
            if (lineTotal.lessThanOrEqualTo(0)) {
              throw new Error("INVALID_RETURN_AMOUNT");
            }
            const costAmount = saleItem.costAmount !== null
              ? calculateReturnCost({
                  soldQuantity: saleItem.quantity,
                  originalCostAmount: saleItem.costAmount,
                  previouslyReturnedQuantity: returnedQuantity,
                  returnQuantity: quantity,
                })
              : null;

            total = total.add(lineTotal);
            returnItems.push({
              saleItemId: saleItem.id,
              productId: saleItem.productId,
              productName: saleItem.productName,
              quantity,
              lineTotal,
              costAmount,
            });
          }
          if (returnItems.length === 0 || total.greaterThan(MAX_AMOUNT)) {
            throw new Error("INVALID_RETURN_AMOUNT");
          }

          const salePayments =
            sale.payments.length > 0
              ? sale.payments
              : sale.paymentMethod === "MIXED"
                ? []
                : [
                    await tx.salePayment.create({
                      data: {
                        storeId: user.storeId,
                        saleId: sale.id,
                        method: sale.paymentMethod,
                        amount: sale.total,
                      },
                    }),
                  ];
          const previousReturnPayments = sale.returns.flatMap(
            (saleReturn) => saleReturn.payments,
          );
          const remainingPayments = salePayments.flatMap((payment) => {
            if (
              payment.method !== "CASH" &&
              payment.method !== "CARD" &&
              payment.method !== "CREDIT"
            ) {
              throw new Error("INVALID_RETURN_ALLOCATION");
            }
            const alreadyRefunded = previousReturnPayments
              .filter((entry) => entry.salePaymentId === payment.id)
              .reduce(
                (sum, entry) => sum.add(entry.amount),
                new Prisma.Decimal(0),
              );
            const remaining = payment.amount.sub(alreadyRefunded);
            return remaining.greaterThan(0)
              ? [{ id: payment.id, method: payment.method, amount: remaining }]
              : [];
          });
          const paymentAllocations = allocateProportionally(total, remainingPayments);
          const refundedMethods = new Set(
            paymentAllocations.map((allocation) => allocation.method),
          );
          const returnMethod =
            refundedMethods.size > 1
              ? "MIXED"
              : paymentAllocations[0]?.method;
          if (!returnMethod) throw new Error("INVALID_RETURN_ALLOCATION");
          const creditAmount = paymentAllocations
            .filter((allocation) => allocation.method === "CREDIT")
            .reduce(
              (sum, allocation) => sum.add(allocation.amount),
              new Prisma.Decimal(0),
            );

          await reduceUnpaidProductCreditForReturn(tx, user.storeId, sale, returnItems, creditAmount);

          const saleReturn = await tx.saleReturn.create({
            data: {
              storeId: user.storeId,
              saleId: sale.id,
              userId: user.id,
              type,
              method: returnMethod,
              total,
              note: note || null,
              items: {
                create: returnItems.map(({ saleItemId, productName, quantity, lineTotal, costAmount }) => ({
                  saleItemId,
                  productName,
                  quantity,
                  lineTotal,
                  costAmount,
                })),
              },
              payments: {
                create: paymentAllocations.map((allocation) => ({
                  storeId: user.storeId,
                  salePaymentId: allocation.salePaymentId,
                  method: allocation.method,
                  amount: allocation.amount,
                })),
              },
            },
            select: { id: true },
          });

          await tx.auditEvent.create({ data: {
            storeId: user.storeId, actorUserId: user.id, action: "SALE_" + type,
            details: JSON.stringify({ saleId: sale.id, returnId: saleReturn.id, total: total.toFixed(2) }),
          } });
          for (const item of returnItems) {
            const originalItem = sale.items.find(
              (entry) => entry.id === item.saleItemId,
            );

            if (!originalItem) {
              throw new Error("INVALID_PRODUCTS");
            }

            const existingInventory = await tx.inventory.findFirst({
              where: {
                productId: item.productId,
                storeId: user.storeId,
              },
            });

            const isValued =
              existingInventory?.averageCost != null &&
              existingInventory?.inventoryValue != null;

            if (
              (existingInventory?.averageCost != null) !==
              (existingInventory?.inventoryValue != null)
            ) {
              throw new Error("STOCK_VALUE_MISMATCH");
            }

            if (isValued !== (originalItem.costAmount !== null)) {
              throw new Error("RETURN_VALUATION_MISMATCH");
            }

            if (isValued && originalItem.costAmount !== null) {
              const originalJournal = await tx.journalEntry.findUnique({
                where: {
                  storeId_idempotencyKey: {
                    storeId: user.storeId,
                    idempotencyKey: `SALE:${sale.id}`,
                  },
                },
              });

              if (
                !originalJournal ||
                originalJournal.status !== "POSTED" ||
                originalJournal.sourceType !== "SALE" ||
                originalJournal.sourceId !== sale.id
              ) {
                throw new Error("INVALID_ORIGINAL_JOURNAL");
              }

              const costAmount = item.costAmount;

              if (costAmount === null) {
                throw new Error("RETURN_ACCOUNTING_COST_MISSING");
              }

              const valuation = await recordValuedReturnStock(tx, {
                storeId: user.storeId,
                userId: user.id,
                productId: item.productId,
                saleId: sale.id,
                saleReturnId: saleReturn.id,
                quantity: item.quantity,
                costAmount,
                note: type === "CANCELLATION"
                  ? "Satış iptali"
                  : "Satış iadesi",
              });

              if (!valuation.valueChange.eq(costAmount)) {
                throw new Error("STOCK_COST_MISMATCH");
              }

              continue;
            }

            await tx.inventory.upsert({
              where: { productId: item.productId },
              create: {
                productId: item.productId,
                storeId: user.storeId,
                quantity: 0,
              },
              update: {},
            });
            const updated = await tx.inventory.updateMany({
              where: {
                productId: item.productId,
                storeId: user.storeId,
                quantity: { lte: MAX_STOCK.minus(item.quantity) },
                averageCost: null,
                inventoryValue: null,
              },
              data: { quantity: { increment: item.quantity } },
            });
            if (updated.count !== 1) throw new Error("STOCK_LIMIT_EXCEEDED");
            const inventory = await tx.inventory.findFirst({
              where: { productId: item.productId, storeId: user.storeId },
              select: { quantity: true },
            });
            if (!inventory) throw new Error("INVALID_PRODUCTS");
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                storeId: user.storeId,
                userId: user.id,
                saleId: sale.id,
                saleReturnId: saleReturn.id,
                type: "RETURN",
                quantityChange: item.quantity,
                stockBefore: inventory.quantity.sub(item.quantity),
                stockAfter: inventory.quantity,
                note: type === "CANCELLATION" ? "Satış iptali" : "Satış iadesi",
              },
            });
          }

          if (creditAmount.greaterThan(0)) {
            if (!sale.customerId) throw new Error("INVALID_CUSTOMER");
            const balanceUpdated = await tx.customer.updateMany({
              where: {
                id: sale.customerId,
                storeId: user.storeId,
                balance: { gte: MAX_AMOUNT.negated().add(creditAmount) },
              },
              data: { balance: { decrement: creditAmount } },
            });
            if (balanceUpdated.count !== 1) throw new Error("CUSTOMER_CREDIT_LIMIT");
            const customer = await tx.customer.findFirst({
              where: { id: sale.customerId, storeId: user.storeId },
              select: { balance: true },
            });
            if (!customer) throw new Error("INVALID_CUSTOMER");
            await tx.customerLedgerEntry.create({
              data: {
                storeId: user.storeId,
                customerId: sale.customerId,
                saleId: sale.id,
                saleReturnId: saleReturn.id,
                userId: user.id,
                type: "SALE_RETURN",
                amount: creditAmount.negated(),
                balanceAfter: customer.balance,
                method: "CREDIT",
                note: type === "CANCELLATION" ? "Veresiye satış iptali" : "Veresiye satış iadesi",
              },
            });
          }
          for (const allocation of paymentAllocations) {
            if (allocation.method === "CREDIT") continue;
            await createCashMovement(tx, {
              storeId: user.storeId,
              userId: user.id,
              type: "RETURN",
              method: allocation.method,
              amount: allocation.amount.negated(),
              saleReturnId: saleReturn.id,
              note: type === "CANCELLATION" ? "Satış iptali" : "Satış iadesi",
            });
          }

          const returnJournal = await postReturnAccounting(tx, {
            storeId: user.storeId,
            userId: user.id,
            saleId: sale.id,
            returnId: saleReturn.id,
            type,
            total,
            originalItems: sale.items,
            previousItems: sale.returns.flatMap((entry) => entry.items),
            items: returnItems,
            payments: paymentAllocations,
          });
          if (returnJournal && sale.customerId && creditAmount.gt(0)) await classifyReturnCredit(tx, {
            storeId: user.storeId, userId: user.id,
          }, { customerId: sale.customerId, supplierId: null, reduction: creditAmount, reference: saleReturn.id });

          const returnedAfterThis = sale.returns.flatMap((entry) => entry.items);
          const fullyReturned = sale.items.every((saleItem) => {
            const previousQuantity = returnedAfterThis
              .filter((item) => item.saleItemId === saleItem.id)
              .reduce((sum, item) => sum.add(item.quantity), new Prisma.Decimal(0));
            const currentQuantity =
              returnItems.find((item) => item.saleItemId === saleItem.id)?.quantity ??
              new Prisma.Decimal(0);
            return previousQuantity.add(currentQuantity).equals(saleItem.quantity);
          });
          await tx.sale.updateMany({
            where: { id: sale.id, storeId: user.storeId },
            data: {
              status:
                type === "CANCELLATION"
                  ? "VOIDED"
                  : fullyReturned
                    ? "RETURNED"
                    : "PARTIALLY_RETURNED",
            },
          });
          return saleReturn.id;
        });
      } catch (error) {
        const errors: Record<string, string> = {
          ACCOUNTING_TRANSITION_IN_PROGRESS: "accountingTransition",
          SALE_NOT_RETURNABLE: "sale",
          SALE_NOT_FOUND: "sale",
          INVALID_RETURN_ALLOCATION: "amount",
          RETURN_QUANTITY_EXCEEDED: "quantity",
          INVALID_UNIT_QUANTITY: "quantity",
          INVALID_RETURN_AMOUNT: "amount",
          STOCK_LIMIT_EXCEEDED: "stock",
          STOCK_COST_MISMATCH: "stockCost",
          STOCK_VALUE_MISMATCH: "stockValuation",
          STOCK_CONCURRENT_UPDATE: "stockChanged",
          RETURN_VALUATION_MISMATCH: "returnValuation",
          INVALID_ORIGINAL_JOURNAL: "originalJournal",
          RETURN_ACCOUNTING_COST_MISSING: "stockCost",
          INVALID_RETURN_ACCOUNTING_QUANTITY: "quantity",
          INVALID_RETURN_ACCOUNTING_TOTAL: "amount",
          RETURN_ACCOUNTING_PAYMENT_MISMATCH: "amount",
          INVALID_PRODUCTS: "stock",
          INVALID_CUSTOMER: "customer",
          CUSTOMER_CREDIT_LIMIT: "balance",
          CASH_SESSION_REQUIRED: "session",
          REVERSE_POSITION_OFFSET_FIRST: "positionOffset",
          PRODUCT_CREDIT_RETURN_REQUIRES_RECONCILIATION: "productCreditReturn",
        };
        const code = error instanceof Error ? errors[error.message] : undefined;
        if (code) redirect(`/sales/history?error=${code}`);
        throw error;
      }

      revalidatePath("/sales/history");
      revalidatePath("/reports");
      revalidatePath("/cash");
      revalidatePath("/customers");
      redirect(
        `/sales/history?reversed=${encodeURIComponent(returnId)}${pageSuffix}`,
      );
    }

    export async function returnSale(formData: FormData) {
      const user = await requireRole(["OWNER", "MANAGER"]);
      await reverseSale(formData, user, "RETURN");
    }

    export async function cancelSale(formData: FormData) {
      const user = await requireRole(["OWNER", "MANAGER"]);
      await reverseSale(formData, user, "CANCELLATION");
    }
