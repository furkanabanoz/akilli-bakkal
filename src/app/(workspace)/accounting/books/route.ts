import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { statementCsvText, statementRange } from "@/lib/statement-export";

type Row = {
  day: string; number: number; source: string; reference: string; description: string;
  code: string; name: string; debit: Prisma.Decimal; credit: Prisma.Decimal; balance: Prisma.Decimal;
};

export async function GET(request: Request) {
  const { storeId } = await requireRole(["OWNER", "MANAGER"]);
  const query = new URL(request.url).searchParams;
  const range = statementRange(query);
  const ledger = query.get("book") === "ledger";
  const headers = { "Cache-Control": "private, no-store" };
  if (!range) return new Response("Geçerli bir dönem seçin.", { status: 400, headers });
  const rows = await prisma.$queryRaw<Row[]>`
    WITH movements AS (
      SELECT e."entryDate" AS moment, e."entryNumber" AS number, l.id,
        e."sourceType"::text AS source, COALESCE(e.reference, e."sourceId", '') AS reference,
        concat_ws(' · ', e.description, l.description) AS description, a.code, a.name, l.debit, l.credit,
        SUM(l.debit-l.credit) OVER (PARTITION BY a.id ORDER BY e."entryDate", e."entryNumber", l.id) AS balance
      FROM "JournalEntry" e JOIN "JournalLine" l ON l."journalEntryId"=e.id
      JOIN "ChartOfAccount" a ON a.id=l."accountId"
      WHERE e."storeId"=${storeId} AND a."storeId"=${storeId} AND e.status='POSTED'
        AND e."entryDate" < ${range.end}
    )
    SELECT *, to_char(moment AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD') AS day
    FROM movements WHERE moment >= ${range.start}
    ORDER BY ${ledger ? Prisma.sql`code,` : Prisma.empty} moment, number, id LIMIT 20001
  `;
  if (rows.length > 20000) return new Response("20.000 satır aşıldı. Dönemi daraltın.", { status: 422, headers });
  const amount = (n: Prisma.Decimal) => n.toFixed(2).replace(".", ",");
  const csv = ["Tarih;Fiş;Kaynak;Belge;Açıklama;Kod;Hesap;Borç;Alacak" + (ledger ? ";Devir dahil bakiye (B−A)" : "")];
  for (const row of rows) csv.push([
    row.day, row.number, ...[row.source, row.reference, row.description, row.code, row.name].map(statementCsvText),
    amount(row.debit), amount(row.credit), ...(ledger ? [amount(row.balance)] : []),
  ].join(";"));
  return new Response("\uFEFF" + csv.join("\r\n"), { headers: {
    ...headers, "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="' + (ledger ? "buyuk-defter" : "yevmiye") + '.csv"',
  } });
}
