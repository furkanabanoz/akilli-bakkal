import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { businessDay } from "@/lib/customer-credit";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";

type DueRow = { supplierId: string; name: string; consistent: boolean; due: Prisma.Decimal; overdue: Prisma.Decimal; undated: Prisma.Decimal;
  documentedDue: Prisma.Decimal; documentedOverdue: Prisma.Decimal;
  schedule: { date: string; amount: string }[] };
type PositionRow = { side: string; kind: string; amount: Prisma.Decimal; inconsistent: number };
type SupplierVolume = { supplierId: string; name: string; documents: number; volume: Prisma.Decimal; share: Prisma.Decimal };

export async function reviewSupplierObligations(storeId: string, now: Date, details = true, client?: Prisma.TransactionClient) {
  const today = businessDay(now);
  const tradingDay = assistantPeriod("today", now).from;
  const horizon = new Date(+today + 31 * 86_400_000);
  const read = async (tx: Prisma.TransactionClient) => {
    const accounts = await tx.$queryRaw<DueRow[]>`
      WITH sample AS (
        SELECT id, name, balance FROM "Supplier"
        WHERE "storeId"=${storeId} AND balance>0 ORDER BY balance DESC, id
      ), linked AS (
        SELECT p.id, p."supplierId", p."dueDate",
               SUM(e.amount) AS amount,
               COUNT(*) FILTER (WHERE e.type='PURCHASE' AND e.amount=p.total)=1
                 AND COUNT(*) FILTER (WHERE e.type='PURCHASE')=1 AS has_origin
        FROM sample s JOIN "Purchase" p ON p."supplierId"=s.id AND p."storeId"=${storeId}
        JOIN "SupplierLedgerEntry" e ON e."purchaseId"=p.id AND e."supplierId"=s.id AND e."storeId"=${storeId}
        GROUP BY p.id
      ), unlinked AS (
        SELECT DISTINCT e."supplierId" FROM sample s JOIN "SupplierLedgerEntry" e
          ON e."supplierId"=s.id AND e."storeId"=${storeId}
        WHERE e."purchaseId" IS NULL AND e.amount<>0
      ), scheduled AS (
        SELECT "supplierId", "dueDate", SUM(amount) AS amount
        FROM linked WHERE "dueDate">=${today} AND "dueDate"<${horizon} AND amount>0
        GROUP BY "supplierId","dueDate"
      )
      SELECT s.id AS "supplierId", s.name,
        (COALESCE(SUM(l.amount),0)=s.balance AND COALESCE(BOOL_AND(l.amount>=0 AND l.has_origin),false)
          AND u."supplierId" IS NULL) AS consistent,
        COALESCE(SUM(l.amount) FILTER (WHERE l."dueDate">=${today} AND l."dueDate"<${horizon}),0) AS due,
        COALESCE(SUM(l.amount) FILTER (WHERE l."dueDate"<${today}),0) AS overdue,
        COALESCE(SUM(l.amount) FILTER (WHERE l."dueDate" IS NULL),0) AS undated,
        COALESCE(SUM(l.amount) FILTER (WHERE l.has_origin AND l.amount>0 AND l."dueDate">=${today} AND l."dueDate"<${horizon}),0) AS "documentedDue",
        COALESCE(SUM(l.amount) FILTER (WHERE l.has_origin AND l.amount>0 AND l."dueDate"<${today}),0) AS "documentedOverdue",
        (SELECT COALESCE(json_agg(json_build_object('date',to_char(d."dueDate",'YYYY-MM-DD'),'amount',d.amount::text)
          ORDER BY d."dueDate"),'[]'::json) FROM scheduled d WHERE d."supplierId"=s.id) AS schedule
      FROM sample s LEFT JOIN linked l ON l."supplierId"=s.id LEFT JOIN unlinked u ON u."supplierId"=s.id
      GROUP BY s.id,s.name,s.balance,u."supplierId" ORDER BY s.balance DESC,s.id
    `;
    const positions = details ? await tx.$queryRaw<PositionRow[]>`
      WITH position_totals AS (
        SELECT p.id, p.kind, CASE WHEN p."supplierId" IS NULL THEN 'customer' ELSE 'supplier' END AS side,
          SUM(CASE WHEN e.kind='OPEN' THEN e.amount ELSE -e.amount END) AS remaining
        FROM "PartyPosition" p JOIN "PartyPositionEvent" e ON e."positionId"=p.id
        WHERE p."storeId"=${storeId} AND e.kind<>'REVERSE' AND e."createdAt"<=${now}
          AND NOT EXISTS (SELECT 1 FROM "PartyPositionEvent" r WHERE r."positionId"=p.id AND r."reversalOf"=e.id AND r."createdAt"<=${now})
        GROUP BY p.id
      )
      SELECT side, kind, COALESCE(SUM(remaining) FILTER (WHERE remaining>0),0) AS amount,
        COUNT(*) FILTER (WHERE remaining<0)::int AS inconsistent
      FROM position_totals GROUP BY side,kind ORDER BY side,kind
    ` : [];
    const volume = details ? await tx.$queryRaw<SupplierVolume[]>`
      WITH totals AS (
        SELECT s.id AS "supplierId",s.name, COUNT(*)::int AS documents,SUM(p.total) AS volume
        FROM "Purchase" p JOIN "Supplier" s ON s.id=p."supplierId" AND s."storeId"=p."storeId"
        WHERE p."storeId"=${storeId} AND p."createdAt">=${new Date(+tradingDay - 90 * 86_400_000)} AND p."createdAt"<${tradingDay}
        GROUP BY s.id,s.name HAVING SUM(p.total)>0
      )
      SELECT *, volume * 100 / NULLIF(SUM(volume) OVER (),0) AS share
      FROM totals ORDER BY volume DESC,"supplierId" LIMIT 10
    ` : [];
    return { accounts, limited: false, positions, volume };
  };
  return client ? read(client) : prisma.$transaction(read, { isolationLevel: "RepeatableRead" });
}
