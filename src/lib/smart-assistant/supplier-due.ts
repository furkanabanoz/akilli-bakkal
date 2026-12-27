import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { businessDay } from "@/lib/customer-credit";
import { prisma } from "@/lib/prisma";
import { assistantPeriod } from "./conversation";

type DueRow = { supplierId: string; name: string; consistent: boolean; due: Prisma.Decimal; overdue: Prisma.Decimal; undated: Prisma.Decimal;
  documentedDue: Prisma.Decimal; documentedOverdue: Prisma.Decimal;
  reconciliationVerified: boolean; balance: Prisma.Decimal; documented: Prisma.Decimal; unreconciled: Prisma.Decimal;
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
        SELECT id, name, balance FROM "Supplier" WHERE "storeId"=${storeId} AND balance>0
      ), linked AS (
        SELECT p.id, p."supplierId", p."dueDate", COALESCE(SUM(e.amount),0) AS amount,
          COUNT(*) FILTER (WHERE e.type='PURCHASE' AND e.amount=p.total)=1
          AND COUNT(*) FILTER (WHERE e.type='PURCHASE')=1
          AND COALESCE(BOOL_AND(CASE WHEN e.type IN ('PAYMENT','PURCHASE_RETURN') THEN e.amount<=0
            WHEN e.type='OPENING' THEN false ELSE true END),false) AS has_origin
        FROM sample s JOIN "Purchase" p ON p."supplierId"=s.id AND p."storeId"=${storeId}
        LEFT JOIN "SupplierLedgerEntry" e ON e."purchaseId"=p.id AND e."supplierId"=s.id AND e."storeId"=${storeId}
        GROUP BY p.id
      ), residual AS (
        SELECT s.id, COALESCE(SUM(e.amount),0) AS total,
          COALESCE(SUM(-e.amount) FILTER (WHERE e.amount<0 AND NOT EXISTS (
            SELECT 1 FROM linked l WHERE l.id=e."purchaseId" AND l."supplierId"=s.id AND l.has_origin AND l.amount>=0)),0) AS reductions,
          COUNT(*) FILTER (WHERE e.amount<>0 AND NOT EXISTS (
            SELECT 1 FROM linked l WHERE l.id=e."purchaseId" AND l."supplierId"=s.id AND l.has_origin AND l.amount>=0)) AS unmatched
        FROM sample s LEFT JOIN "SupplierLedgerEntry" e ON e."supplierId"=s.id AND e."storeId"=${storeId} GROUP BY s.id
      ), totals AS (
        SELECT s.id, s.name, s.balance, r.total, r.reductions, r.unmatched,
          COALESCE(SUM(l.amount) FILTER (WHERE l.has_origin AND l.amount>=0),0) AS documented,
          COALESCE(BOOL_AND(l.has_origin AND l.amount>=0),false) AS valid
        FROM sample s JOIN residual r ON r.id=s.id LEFT JOIN linked l ON l."supplierId"=s.id
        GROUP BY s.id,s.name,s.balance,r.total,r.reductions,r.unmatched
      ), bounds AS (
        SELECT *, GREATEST(reductions, documented-balance, 0) AS uncertainty,
          (total=balance AND documented=balance AND unmatched=0 AND valid) AS consistent
        FROM totals
      ), dated AS (
        SELECT l."supplierId", l."dueDate", SUM(l.amount) AS amount
        FROM linked l WHERE l.has_origin AND l.amount>0 GROUP BY l."supplierId",l."dueDate"
      ), safe AS (
        SELECT d.*, CASE WHEN b.total=b.balance THEN GREATEST(d.amount-b.uncertainty,0) ELSE 0 END AS confirmed
        FROM dated d JOIN bounds b ON b.id=d."supplierId"
      )
      SELECT b.id AS "supplierId", b.name,b.consistent,b.balance,b.documented,
        (b.total=b.balance) AS "reconciliationVerified",
        GREATEST(b.balance-COALESCE(SUM(d.confirmed),0),0) AS unreconciled,
        COALESCE(SUM(d.confirmed) FILTER (WHERE d."dueDate">=${today} AND d."dueDate"<${horizon}),0) AS due,
        COALESCE(SUM(d.confirmed) FILTER (WHERE d."dueDate"<${today}),0) AS overdue,
        COALESCE(SUM(d.confirmed) FILTER (WHERE d."dueDate" IS NULL),0) AS undated,
        COALESCE(SUM(d.amount) FILTER (WHERE d."dueDate">=${today} AND d."dueDate"<${horizon}),0) AS "documentedDue",
        COALESCE(SUM(d.amount) FILTER (WHERE d."dueDate"<${today}),0) AS "documentedOverdue",
        COALESCE(json_agg(json_build_object('date',to_char(d."dueDate",'YYYY-MM-DD'),'amount',d.confirmed::text)
          ORDER BY d."dueDate") FILTER (WHERE d.confirmed>0 AND d."dueDate">=${today} AND d."dueDate"<${horizon}),'[]'::json) AS schedule
      FROM bounds b LEFT JOIN safe d ON d."supplierId"=b.id
      GROUP BY b.id,b.name,b.consistent,b.balance,b.documented,b.total ORDER BY b.balance DESC,b.id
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
