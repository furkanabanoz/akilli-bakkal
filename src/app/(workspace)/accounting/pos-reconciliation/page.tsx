import Link from "next/link";
import { Prisma } from "@/generated/prisma/client";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { loadPosJournalDays } from "@/lib/accounting/pos-reconciliation";
import { statementRange } from "@/lib/statement-export";
import StatementComparison from "./statement-comparison";

export const dynamic = "force-dynamic";

const day = 86_400_000;
const todayInTurkey = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
const money = (value: Prisma.Decimal) => {
  const [whole, fraction] = value.toFixed(2).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + fraction + " TL";
};

export default async function PosReconciliationPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/accounting/pos-reconciliation");
  const query = await searchParams;
  const today = todayInTurkey();
  const defaultFrom = new Date(Date.parse(today + "T00:00:00Z") - 6 * day).toISOString().slice(0, 10);
  const from = typeof query.from === "string" ? query.from : query.from === undefined ? defaultFrom : "";
  const to = typeof query.to === "string" ? query.to : query.to === undefined ? today : "";
  const range = statementRange(new URLSearchParams({ from, to }));
  const store = await prisma.store.findUniqueOrThrow({
    where: { id: user.storeId },
    select: { accountingStatus: true, accountingActivatedAt: true },
  });
  const readyRange = range && store.accountingStatus === "ACTIVE" && store.accountingActivatedAt !== null && range.start >= store.accountingActivatedAt && to <= today;
  const rows = range ? await loadPosJournalDays(user.storeId, range) : [];
  const totals = rows.reduce((total, row) => ({
    receipts: total.receipts.plus(row.receipts),
    refunds: total.refunds.plus(row.refunds),
    other: total.other.plus(row.otherDebit).minus(row.otherCredit),
  }), { receipts: new Prisma.Decimal(0), refunds: new Prisma.Decimal(0), other: new Prisma.Decimal(0) });
  const net = totals.receipts.minus(totals.refunds);

  return (
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 text-foreground tabular-nums">
      <Link href="/accounting" className="inline-flex min-h-11 items-center text-sm font-medium text-emerald-700 hover:underline">← Muhasebe yönetimi</Link>
      <header>
        <h1 className="text-2xl font-semibold">POS mutabakat önizlemesi</h1>
        <p className="mt-1 text-sm text-muted-foreground">108 POS Tahsilatları hesabının kesinleşmiş kart işlemlerini karşılaştırın. Banka bağlantısı veya otomatik mahsup yoktur.</p>
      </header>
      <form action="/accounting/pos-reconciliation" className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="min-w-0 text-sm font-medium">Başlangıç tarihi
          <input required type="date" name="from" defaultValue={from} className="mt-1 block min-h-11 w-full rounded-lg border bg-background px-3" />
        </label>
        <label className="min-w-0 text-sm font-medium">Bitiş tarihi
          <input required type="date" name="to" defaultValue={to} className="mt-1 block min-h-11 w-full rounded-lg border bg-background px-3" />
        </label>
        <button type="submit" className="min-h-11 rounded-lg bg-emerald-700 px-5 font-semibold text-white">Göster</button>
      </form>
      {!range ? <p role="alert" className="rounded-lg border p-3 text-sm text-destructive">En fazla 366 günlük geçerli bir tarih aralığı seçin.</p> : <>
        {!readyRange && <p role="alert" className="rounded-lg border border-amber-500 bg-amber-50 p-3 text-sm text-amber-950">
          Karşılaştırma için muhasebenin seçilen dönemin başından beri aktif olması ve dönemin geleceği kapsamaması gerekir. Eski veya eksik fişler dahil olmayabilir; karşılaştırma bu dönem için kapalıdır.
        </p>}
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { label: "Kayıtlı kart girişleri", value: totals.receipts },
            { label: "Kayıtlı kart çıkışları", value: totals.refunds },
            { label: "Net kart işlem tutarı", value: net },
          ].map(card => <div key={card.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{card.label}</p>
            <p className="mt-1 text-xl font-semibold break-all">{money(card.value)}</p>
          </div>)}
        </div>
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="text-lg font-semibold">Günlük hareketler</h2>
          <p className="text-sm text-muted-foreground">Türkiye işlem tarihine göre satış, iade ve müşteri tahsilatı kaynaklı 108 borç/alacak hareketleri. Açılış, manuel ve diğer 108 kayıtları net kart işlemine eklenmez.</p>
          {rows.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Bu dönemde kesinleşmiş 108 hesap hareketi yok.</p> :
            <div className="overflow-x-auto">
              <table className="w-full min-w-[660px] text-left text-sm">
                <thead className="border-b bg-muted/40"><tr>
                  <th scope="col" className="p-2">İşlem günü</th>
                  <th scope="col" className="p-2 text-right">Giriş</th>
                  <th scope="col" className="p-2 text-right">Çıkış</th>
                  <th scope="col" className="p-2 text-right">Net kart</th>
                  <th scope="col" className="p-2 text-right">Diğer 108 net</th>
                  <th scope="col" className="p-2 text-right">Defter fişi</th>
                </tr></thead>
                <tbody className="divide-y">
                  {rows.map(row => <tr key={row.day}>
                    <th scope="row" className="p-2 font-medium whitespace-nowrap">{row.day.split("-").reverse().join(".")}</th>
                    <td className="p-2 text-right whitespace-nowrap">{money(row.receipts)}</td>
                    <td className="p-2 text-right whitespace-nowrap">{money(row.refunds)}</td>
                    <td className="p-2 text-right font-medium whitespace-nowrap">{money(row.receipts.minus(row.refunds))}</td>
                    <td className="p-2 text-right whitespace-nowrap">{money(row.otherDebit.minus(row.otherCredit))}</td>
                    <td className="p-2 text-right">{row.activity}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>}
          <p className="text-sm text-muted-foreground">Karşılaştırmaya dahil edilmeyen diğer 108 hareketlerinin dönem neti: <strong>{money(totals.other)}</strong>.</p>
        </section>
        {to === today && <p className="text-sm text-muted-foreground">Bugünün işlem günü henüz tamamlanmamış olabilir; harici raporla aynı kapanış kapsamını kullanın.</p>}
        {readyRange && <StatementComparison key={from + ":" + to} bookNet={net.toFixed(2)} />}
      </>}
    </main>
  );
}
