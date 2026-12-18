import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { statementCsvText, statementRange } from "@/lib/statement-export";

type TrialRow = {
  type: string;
  code: string;
  name: string;
  opening: Prisma.Decimal;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
};

export async function GET(request: Request) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const query = new URL(request.url).searchParams;
  const range = statementRange(query);
  const headers = { "Cache-Control": "private, no-store" };
  if (!range) return new Response("En fazla 366 günlük geçerli bir tarih aralığı seçin.", { status: 400, headers });
  const { start, end } = range;
  const rows = await prisma.$queryRaw<TrialRow[]>`
    SELECT account.code, account.name, account.type::text AS type,
      COALESCE(SUM(line.debit - line.credit) FILTER (WHERE entry."entryDate" < ${start}), 0) AS opening,
      COALESCE(SUM(line.debit) FILTER (WHERE entry."entryDate" >= ${start}), 0) AS debit,
      COALESCE(SUM(line.credit) FILTER (WHERE entry."entryDate" >= ${start}), 0) AS credit
    FROM "ChartOfAccount" account
    JOIN "JournalLine" line ON line."accountId" = account.id
    JOIN "JournalEntry" entry ON entry.id = line."journalEntryId"
    WHERE account."storeId" = ${user.storeId} AND entry."storeId" = ${user.storeId}
      AND entry.status = 'POSTED' AND entry."entryDate" < ${end}
    GROUP BY account.id, account.code, account.name
    ORDER BY account.code
  `;
  const amount = (value: Prisma.Decimal) => value.toFixed(2).replace(".", ",");
  if (query.get("report") === "summary") {
    const zero = rows[0]?.debit.mul(0);
    if (!zero) return new Response("Bu dönemin sonuna kadar kesinleşmiş kayıt bulunamadı.", { status: 404, headers });
    const sum = (filter: (row: TrialRow) => boolean, opening = false) =>
      rows.filter(filter).reduce((total, row) =>
        total.plus(row.debit).minus(row.credit).plus(opening ? row.opening : 0), zero);
    const assets = sum(row => row.type === "ASSET", true);
    const debt = sum(row => row.type === "LIABILITY", true).negated();
    const equity = sum(row => row.type === "EQUITY", true).negated();
    const result = sum(row => ["REVENUE", "EXPENSE"].includes(row.type), true).negated();
    const sales = sum(row => ["600", "610"].includes(row.code)).negated();
    const cost = sum(row => row.code === "621");
    const revenue = sum(row => row.type === "REVENUE").negated();
    const expenses = sum(row => row.type === "EXPENSE");
    const csv = [
      "Yalnız kesinleşmiş fişler;TL",
      "Dönem başlangıcı;" + query.get("from"), "Dönem sonu;" + query.get("to"),
      "Eksik açılışlar ve fişsiz işlemler dahil değildir;Resmî beyan değildir",
      "Gelir tablosu;Dönem",
      "Net satışlar;" + amount(sales), "Satış maliyeti ve maliyet farkları;" + amount(cost),
      "Brüt kâr;" + amount(sales.minus(cost)), "Toplam gelir;" + amount(revenue),
      "Toplam gider;" + amount(expenses), "Kayıtlı net sonuç;" + amount(revenue.minus(expenses)),
      "Bilanço;Dönem sonu", "Varlıklar;" + amount(assets), "Yükümlülükler;" + amount(debt),
      "Özkaynak hesapları;" + amount(equity), "Kapanmamış birikimli sonuç;" + amount(result),
      "Bilanço farkı;" + amount(assets.minus(debt).minus(equity).minus(result)),
      "Hesap;Devir;Giriş;Çıkış;Kapanış",
      ...rows.filter(row => ["100","102","108"].includes(row.code)).map(row => [
        statementCsvText(row.code + " " + row.name), amount(row.opening), amount(row.debit),
        amount(row.credit), amount(row.opening.plus(row.debit).minus(row.credit)),
      ].join(";")),
      "Hesap hareketleri iç transferleri de kapsar. POS tahsilatı nakit değildir.;",
    ];
    return new Response("\uFEFF" + csv.join("\r\n"), { headers: {
      ...headers, "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="finansal-ozet.csv"',
    } });
  }
  const lines = [
    "Hesap kodu;Hesap;Devir net (B−A);Dönem borç;Dönem alacak;Kapanış net (B−A)",
    ...rows.map(row => [
      statementCsvText(row.code), statementCsvText(row.name), amount(row.opening),
      amount(row.debit), amount(row.credit), amount(row.opening.plus(row.debit).minus(row.credit)),
    ].join(";")),
  ];
  return new Response(`\uFEFF${lines.join("\r\n")}`, { headers: {
    ...headers, "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="donem-mizani.csv"',
  } });
}
