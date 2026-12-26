import "server-only";

import { Prisma } from "@/generated/prisma/client";

export async function getPostedSalesTotals(
  tx: Prisma.TransactionClient,
  storeId: string,
  from: Date,
  to: Date,
) {
  const rows = await tx.$queryRaw<{
    netSales: Prisma.Decimal;
    costOfGoods: Prisma.Decimal;
    vat: Prisma.Decimal;
  }[]>`
    SELECT
      COALESCE(SUM(
        CASE WHEN a."code" IN ('600', '610')
          THEN jl."credit" - jl."debit"
          ELSE 0
        END
      ), 0) AS "netSales",
      COALESCE(SUM(
        CASE WHEN a."code" = '621'
          THEN jl."debit" - jl."credit"
          ELSE 0
        END
      ), 0) AS "costOfGoods",
      COALESCE(SUM(
        CASE WHEN a."code" = '391'
          THEN jl."credit" - jl."debit"
          ELSE 0
        END
      ), 0) AS "vat"
    FROM "JournalLine" jl
    JOIN "JournalEntry" je
      ON je."id" = jl."journalEntryId"
    JOIN "ChartOfAccount" a
      ON a."id" = jl."accountId"
    WHERE je."storeId" = ${storeId}
      AND a."storeId" = ${storeId}
      AND je."status" = 'POSTED'
      AND je."sourceType" IN ('SALE', 'SALE_RETURN')
      AND je."entryDate" >= ${from}
      AND je."entryDate" < ${to}
  `;

  const zero = new Prisma.Decimal(0);

  const netSales = rows[0]?.netSales ?? zero;
  const costOfGoods = rows[0]?.costOfGoods ?? zero;
  const vat = rows[0]?.vat ?? zero;

  return {
    netSales,
    costOfGoods,
    vat,
    grossRevenue: netSales.plus(vat),
    grossProfit: netSales.minus(costOfGoods),
  };
}

export async function getLegacySalesTotals(
  tx: Prisma.TransactionClient,
  storeId: string,
  from: Date,
  to: Date,
) {
  const rows = await tx.$queryRaw<{
    netSales: Prisma.Decimal;
    costOfGoods: Prisma.Decimal;
    unknownCostCount: number;
  }[]>`
    WITH activity AS (
      SELECT
        si."lineTotal" * 100 / (100 + si."vatRate") AS net,
        CASE WHEN COALESCE(
          si."costAmount",
          si."unitCost" * si."quantity"
        ) >= 0 THEN COALESCE(
          si."costAmount",
          si."unitCost" * si."quantity"
        ) ELSE NULL END AS cost
      FROM "SaleItem" si
      JOIN "Sale" s ON s."id" = si."saleId"
      WHERE s."storeId" = ${storeId}
        AND s."createdAt" >= ${from}
        AND s."createdAt" < ${to}
        AND NOT EXISTS (
          SELECT 1 FROM "JournalEntry" je
          WHERE je."storeId" = s."storeId"
            AND je."sourceType" = 'SALE'
            AND je."sourceId" = s."id"
            AND je."status" = 'POSTED'
        )

      UNION ALL

      SELECT
        -sri."lineTotal" * 100 / (100 + si."vatRate") AS net,
        CASE WHEN COALESCE(
          sri."costAmount",
          si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
          si."unitCost" * sri."quantity"
        ) >= 0 THEN -COALESCE(
          sri."costAmount",
          si."costAmount" * sri."quantity" / NULLIF(si."quantity", 0),
          si."unitCost" * sri."quantity"
        ) ELSE NULL END AS cost
      FROM "SaleReturnItem" sri
      JOIN "SaleReturn" sr ON sr."id" = sri."returnId"
      JOIN "SaleItem" si ON si."id" = sri."saleItemId"
      JOIN "Sale" s ON s."id" = sr."saleId" AND si."saleId" = s."id"
      WHERE sr."storeId" = ${storeId}
        AND s."storeId" = ${storeId}
        AND sr."createdAt" >= ${from}
        AND sr."createdAt" < ${to}
        AND NOT EXISTS (
          SELECT 1 FROM "JournalEntry" je
          WHERE je."storeId" = sr."storeId"
            AND je."sourceType" = 'SALE_RETURN'
            AND je."sourceId" = sr."id"
            AND je."status" = 'POSTED'
        )
    )
    SELECT
      ROUND(COALESCE(SUM(net), 0), 2) AS "netSales",
      ROUND(COALESCE(SUM(cost), 0), 2) AS "costOfGoods",
      COUNT(*) FILTER (WHERE cost IS NULL)::INTEGER AS "unknownCostCount"
    FROM activity
  `;

  const zero = new Prisma.Decimal(0);

  const netSales = rows[0]?.netSales ?? zero;
  const costOfGoods = rows[0]?.costOfGoods ?? zero;

  return {
    netSales,
    costOfGoods,
    grossProfit: netSales.minus(costOfGoods),
    unknownCostCount: rows[0]?.unknownCostCount ?? 0,
  };
}

export async function getFinancialSalesTotals(
  tx: Prisma.TransactionClient,
  storeId: string,
  from: Date,
  to: Date,
) {
  const posted = await getPostedSalesTotals(tx, storeId, from, to);
  const legacy = await getLegacySalesTotals(tx, storeId, from, to);

  const netSales = posted.netSales.plus(legacy.netSales);
  const costOfGoods = posted.costOfGoods.plus(legacy.costOfGoods);

  return {
    netSales,
    costOfGoods,
    grossProfit: netSales.minus(costOfGoods),
    unknownCostCount: legacy.unknownCostCount,
  };
}
