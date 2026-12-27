import { istanbulDayStart, addCalendarDays } from "@/lib/smart-assistant/time";
import { getFinancialSalesTotals } from "@/lib/accounting/report-totals";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { authOptions } from "@/lib/auth";
import { consumeRateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { paymentMethodLabel } from "@/lib/payment-labels";

const MAX_ROWS = 10_000;

type ProductExportRow = {
  productId: string;
  productName: string;
  quantity: Prisma.Decimal;
  revenue: Prisma.Decimal;
  grossProfit: Prisma.Decimal;
  netSales: Prisma.Decimal;
  costOfGoods: Prisma.Decimal;
  unknownCostCount: number;
};

function parseDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
}

function cell(value: string | number | null) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function csvResponse(
  rows: (string | number | null)[][],
  filename: string,
) {
  const csv = `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      storeId: true,
      role: true,
      active: true,
      emailVerified: true,
      authVersion: true,
    },
  });
  if (
    !user ||
    !user.active ||
    !user.emailVerified ||
    user.storeId !== session.user.storeId ||
    user.authVersion !== session.user.authVersion ||
    (user.role !== "OWNER" && user.role !== "MANAGER")
  ) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const rateLimit = await consumeRateLimit("report-csv-export", user.id, 10, 60_000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "rate_limited" },
      {
        status: 429,
        headers: {
          "Retry-After": String(rateLimit.retryAfterSeconds),
          "Cache-Control": "private, no-store",
        },
      },
    );
  }

  const url = new URL(request.url);
  const exportType = url.searchParams.get("type") ?? "activity";
  const from = parseDate(url.searchParams.get("from"));
  const to = parseDate(url.searchParams.get("to"));
  if (
    !["activity", "cash", "products", "financial"].includes(exportType) ||
    !from ||
    !to ||
    from > to ||
    to.getTime() - from.getTime() >= 366 * 86_400_000
  ) {
    return NextResponse.json({ error: "invalid_date_range" }, { status: 400 });
  }
  const startInclusive = istanbulDayStart(from.toISOString().slice(0, 10));
  const endExclusive = istanbulDayStart(addCalendarDays(to.toISOString().slice(0, 10), 1));
  const where = {
    storeId: user.storeId,
    createdAt: { gte: startInclusive, lt: endExclusive },
  };
  const dateSuffix = `${from.toISOString().slice(0, 10)}-${to
      .toISOString()
      .slice(0, 10)}`;
  if (exportType === "financial") {
    const result = await prisma.$transaction(async (tx) => {
      const totals = await getFinancialSalesTotals(
        tx,
        user.storeId,
        startInclusive,
        endExclusive,
      );

      const expenses = await tx.expense.aggregate({
        where,
        _sum: { amount: true },
      });

      return { totals, expenses };
    }, { isolationLevel: "RepeatableRead" });

    const { totals, expenses } = result;
    const expenseTotal = Number(expenses._sum.amount ?? 0);
    const complete = totals.unknownCostCount === 0;

    return csvResponse(
      [
        ["Finansal gösterge", "Tutar (TRY)"],
        ["KDV hariç satış geliri", Number(totals.netSales.toFixed(2))],
        ["Satış maliyeti", complete ? Number(totals.costOfGoods.toFixed(2)) : null],
        ["Brüt kâr", complete ? Number(totals.grossProfit.toFixed(2)) : null],
        ["Toplam gider", expenseTotal],
        ["Tahmini faaliyet sonucu", complete
          ? Number(totals.grossProfit.minus(expenseTotal).toFixed(2))
          : null],
        ["Maliyeti eksik kalem", totals.unknownCostCount],
        ["Not", "Muhasebeleştirilmemiş geçmiş işlemler tahmini hesaplanır."],
      ],
      `akilli-bakkal-finansal-ozet-${dateSuffix}.csv`,
    );
  }

  if (exportType === "cash") {
      const movementCount = await prisma.cashMovement.count({ where });
      if (movementCount > MAX_ROWS) {
        return NextResponse.json(
          { error: "range_too_large", maxRows: MAX_ROWS },
          { status: 413 },
        );
      }
      const movements = await prisma.cashMovement.findMany({
        where,
        select: {
          id: true,
          createdAt: true,
          type: true,
          method: true,
          amount: true,
          note: true,
          saleId: true,
          saleReturnId: true,
          customerLedgerEntryId: true,
          supplierLedgerEntryId: true,
          expenseId: true,
        },
        orderBy: { createdAt: "asc" },
        take: MAX_ROWS + 1,
      });
      if (movements.length > MAX_ROWS) {
        return NextResponse.json(
          { error: "range_too_large", maxRows: MAX_ROWS },
          { status: 413 },
        );
      }
      return csvResponse(
        [
          ["Tarih", "Hareket türü", "Yöntem", "Tutar", "Not", "Referans"],
          ...movements.map((movement) => [
            movement.createdAt.toISOString(),
            movement.type,
            movement.method,
            Number(movement.amount),
            movement.note,
            movement.saleId ??
              movement.saleReturnId ??
              movement.customerLedgerEntryId ??
              movement.supplierLedgerEntryId ??
              movement.expenseId ??
              movement.id,
          ]),
        ],
        `akilli-bakkal-kasa-${dateSuffix}.csv`,
      );
  }

  if (exportType === "products") {
      const products = await prisma.$queryRaw<ProductExportRow[]>`
        SELECT
          activity."productId" AS "productId",
          MAX(activity."productName") AS "productName",
          SUM(activity."quantity") AS "quantity",
          SUM(activity."revenue") AS "revenue",
          SUM(activity."netSales") AS "netSales",
          SUM(activity."costOfGoods") AS "costOfGoods",
          SUM(activity."grossProfit") AS "grossProfit",
          SUM(activity."unknownCostCount")::INTEGER AS "unknownCostCount"
        FROM (
          SELECT
            si."productId",
            si."productName",
            si."quantity",
            si."lineTotal" AS "revenue",
            si."lineTotal" * 100 / (100 + si."vatRate") AS "netSales",
            (CASE WHEN COALESCE(
              si."costAmount",
              si."unitCost" * si."quantity"
            ) >= 0 THEN COALESCE(
              si."costAmount",
              si."unitCost" * si."quantity"
            ) ELSE NULL END) AS "costOfGoods",
            CASE
              WHEN (CASE WHEN COALESCE(si."costAmount", si."unitCost" * si."quantity") >= 0 THEN COALESCE(si."costAmount", si."unitCost" * si."quantity") ELSE NULL END) >= 0
              THEN
                si."lineTotal" * 100 / (100 + si."vatRate")
                - (CASE WHEN COALESCE(
                    si."costAmount",
                    si."unitCost" * si."quantity"
                  ) >= 0 THEN COALESCE(
                    si."costAmount",
                    si."unitCost" * si."quantity"
                  ) ELSE NULL END)
              ELSE 0
            END AS "grossProfit",
            CASE WHEN (CASE WHEN COALESCE(si."costAmount", si."unitCost" * si."quantity") >= 0 THEN COALESCE(si."costAmount", si."unitCost" * si."quantity") ELSE NULL END) IS NULL THEN 1 ELSE 0 END AS "unknownCostCount"
          FROM "SaleItem" si
          JOIN "Sale" s ON s."id" = si."saleId"
          WHERE s."storeId" = ${user.storeId}
            AND s."createdAt" >= ${startInclusive}
            AND s."createdAt" < ${endExclusive}

          UNION ALL

          SELECT
            si."productId",
            si."productName",
            -sri."quantity" AS "quantity",
            -sri."lineTotal" AS "revenue",
            -sri."lineTotal" * 100 / (100 + si."vatRate") AS "netSales",
            -(CASE WHEN COALESCE(
              sri."costAmount",
              si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
              si."unitCost" * sri."quantity"
            ) >= 0 THEN COALESCE(
              sri."costAmount",
              si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
              si."unitCost" * sri."quantity"
            ) ELSE NULL END) AS "costOfGoods",
            CASE
              WHEN (CASE WHEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") >= 0 THEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") ELSE NULL END) >= 0
              THEN -(
                sri."lineTotal" * 100 / (100 + si."vatRate")
                - (CASE WHEN COALESCE(
                    sri."costAmount",
                    si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
                    si."unitCost" * sri."quantity"
                  ) >= 0 THEN COALESCE(
                    sri."costAmount",
                    si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
                    si."unitCost" * sri."quantity"
                  ) ELSE NULL END)
              )
              ELSE 0
            END AS "grossProfit",
            CASE WHEN (CASE WHEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") >= 0 THEN COALESCE(sri."costAmount", si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0), si."unitCost" * sri."quantity") ELSE NULL END) IS NULL THEN 1 ELSE 0 END AS "unknownCostCount"
          FROM "SaleReturnItem" sri
          JOIN "SaleReturn" sr ON sr."id" = sri."returnId"
          JOIN "SaleItem" si ON si."id" = sri."saleItemId"
          JOIN "Sale" s ON s."id" = sr."saleId" AND si."saleId" = s."id"
          WHERE sr."storeId" = ${user.storeId}
          AND s."storeId" = ${user.storeId}
            AND sr."createdAt" >= ${startInclusive}
            AND sr."createdAt" < ${endExclusive}
        ) activity
        GROUP BY activity."productId"
        ORDER BY SUM(activity."revenue") DESC
        LIMIT 100
      `;
      return csvResponse(
        [
          ["Ürün", "Ürün kimliği", "Net miktar", "Net ciro (KDV dahil)", "KDV hariç gelir", "Satış maliyeti", "Tahmini brüt kâr (KDV hariç)", "Tahmini brüt kâr marjı (%)", "Maliyeti eksik kalem"],
          ...products.map((product) => [
            product.productName,
            product.productId,
            Number(product.quantity),
            Number(product.revenue),
            Number(product.netSales.toFixed(2)),
            product.unknownCostCount > 0 ? "" : Number(product.costOfGoods.toFixed(2)),
            product.unknownCostCount > 0 ? "" : Number(product.grossProfit.toFixed(2)),
            product.unknownCostCount === 0 && product.netSales.gt(0)
              ? Number(product.grossProfit.div(product.netSales).mul(100).toFixed(2))
              : "",
            product.unknownCostCount,
          ]),
        ],
        `akilli-bakkal-urun-performansi-${dateSuffix}.csv`,
      );
  }

  const [saleCount, returnCount, expenseCount] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.saleReturn.count({ where }),
    prisma.expense.count({ where }),
  ]);
  if (saleCount + returnCount + expenseCount > MAX_ROWS) {
    return NextResponse.json(
      { error: "range_too_large", maxRows: MAX_ROWS },
      { status: 413 },
    );
  }

  const [sales, returns, expenses] = await Promise.all([
    prisma.sale.findMany({
      where,
      select: {
        id: true,
        createdAt: true,
        total: true,
        discountTotal: true,
        paymentMethod: true,
        status: true,
        payments: { select: { method: true, amount: true } },
      },
      orderBy: { createdAt: "asc" },
      take: MAX_ROWS + 1,
    }),
    prisma.saleReturn.findMany({
      where,
      select: {
        id: true,
        saleId: true,
        createdAt: true,
        total: true,
        method: true,
        type: true,
        payments: { select: { method: true, amount: true } },
      },
      orderBy: { createdAt: "asc" },
      take: MAX_ROWS + 1,
    }),
    prisma.expense.findMany({
      where,
      include: { category: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
      take: MAX_ROWS + 1,
    }),
  ]);
  if (sales.length + returns.length + expenses.length > MAX_ROWS) {
    return NextResponse.json(
      { error: "range_too_large", maxRows: MAX_ROWS },
      { status: 413 },
    );
  }

  const rows: (string | number | null)[][] = [
    ["Tür", "Tarih", "Referans", "Açıklama", "Ödeme", "Tutar", "Durum"],
    ...sales.map((sale) => [
      "SATIŞ",
      sale.createdAt.toISOString(),
      sale.id,
      `İndirim: ${sale.discountTotal}`,
      sale.payments
        .map(
          (payment) =>
            `${paymentMethodLabel(payment.method)}: ${Number(payment.amount).toFixed(2)}`,
        )
        .join("; ") || paymentMethodLabel(sale.paymentMethod),
      Number(sale.total),
      sale.status,
    ]),
    ...returns.map((entry) => [
      entry.type === "CANCELLATION" ? "İPTAL" : "İADE",
      entry.createdAt.toISOString(),
      entry.id,
      `Satış: ${entry.saleId}`,
      entry.payments
        .map(
          (payment) =>
            `${paymentMethodLabel(payment.method)}: ${Number(payment.amount).toFixed(2)}`,
        )
        .join("; ") || paymentMethodLabel(entry.method),
      -Number(entry.total),
      entry.type,
    ]),
    ...expenses.map((expense) => [
      "GİDER",
      expense.createdAt.toISOString(),
      expense.id,
      expense.category.name + (expense.note ? ` · ${expense.note}` : ""),
      expense.method,
      -Number(expense.amount),
      "KAYDEDİLDİ",
    ]),
  ];
  return csvResponse(rows, `akilli-bakkal-islemler-${dateSuffix}.csv`);
}
