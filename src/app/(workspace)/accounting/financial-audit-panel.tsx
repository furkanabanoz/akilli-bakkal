import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { AUDIT_PREVIEW_LIMIT, type FinancialAudit } from "@/lib/accounting/financial-audit";

const date = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeZone: "Europe/Istanbul" });

function money(value: Prisma.Decimal | null) {
  if (value === null) return "Eksik";
  if (!value.isFinite()) return "Geçersiz tutar";
  const [integer, fraction] = value.abs().toFixed(2).split(".");
  return `${value.isNegative() ? "-" : ""}₺${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${fraction}`;
}

function Count({ total }: { total: number }) {
  return <span className={`rounded-md px-2 py-1 text-xs font-semibold ${total ? "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200" : "bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-200"}`}>
    {total ? `${total} inceleme adayı` : "Fark bulunmadı"}
  </span>;
}

function ResultLimit({ total }: { total: number }) {
  return total > AUDIT_PREVIEW_LIMIT
    ? <p className="text-xs text-muted-foreground">İlk {AUDIT_PREVIEW_LIMIT} aday gösteriliyor; toplam {total}. Tüm sonuçlar bu önizlemede listelenmez.</p>
    : null;
}

function PartySection({ result, kind }: { result: FinancialAudit["customers"]; kind: "customers" | "suppliers" }) {
  const title = kind === "customers" ? "Müşteri cari bakiyeleri" : "Tedarikçi cari bakiyeleri";
  return <section className="space-y-3 rounded-xl border border-border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2><Count total={result.total}/></div>
    {!result.rows.length ? <p className="text-sm text-muted-foreground">Kart bakiyeleri kayıtlı hareket toplamlarıyla eşleşiyor.</p> : <ul className="divide-y divide-border">
      {result.rows.map(row => <li key={row.id} className="space-y-2 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link prefetch={false} href={`/${kind}/${encodeURIComponent(row.id)}`} className="min-w-0 break-words font-medium underline underline-offset-4">{row.name}</Link>
          {!row.active && <span className="text-xs text-muted-foreground">Arşivlenmiş</span>}
        </div>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">Kart bakiyesi</dt><dd>{money(row.cardBalance)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Hareket toplamı</dt><dd>{money(row.movementBalance)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Fark</dt><dd className="font-semibold">{money(row.difference)}</dd></div>
        </dl>
      </li>)}
    </ul>}
    <ResultLimit total={result.total}/>
  </section>;
}

export default function FinancialAuditPanel({ audit, storeName }: { audit: FinancialAudit; storeName: string }) {
  const scopeTotal = Object.values(audit.scope).reduce((sum, n) => sum + n, 0);
  const findings = audit.customers.total + audit.suppliers.total + audit.cash.total + audit.journals.total + audit.sources.total + audit.sourceAmounts.total + scopeTotal;
  return <main data-ui-page="finance" className="min-h-screen min-w-0 bg-background p-4 text-foreground tabular-nums [overflow-wrap:anywhere] sm:p-6">
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link prefetch={false} href="/accounting" className="mb-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline"><ArrowLeft size={16} aria-hidden="true"/> Muhasebeye dön</Link>
          <div className="flex items-center gap-3">
            <ShieldCheck size={28} className="shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true"/>
            <div><h1 className="text-2xl font-bold">Finansal denetim merkezi</h1><p className="text-sm text-muted-foreground">{storeName} · Tüm kayıtlı dönemler</p></div>
          </div>
        </div>
        <form action="/accounting" method="get"><input type="hidden" name="audit" value="1"/><button type="submit" className="min-h-11 rounded-lg border border-border px-4 text-sm font-medium hover:bg-muted">Yeniden tara</button></form>
      </header>
      <section className="rounded-xl border border-border bg-card p-4" aria-label="Denetim özeti">
        <p className="text-lg font-semibold">{findings ? "İncelenmesi gereken kayıtlar var" : "Bu kontrollerde tutarsızlık bulunmadı"}</p>
        <p className="mt-1 text-sm text-muted-foreground">Cari kart, kapanmış kasa, kesinleşmiş yevmiye fişi ve mağaza kapsamı{audit.sources.available ? ", ayrıca seçili işlem bağlantıları ve brüt işlem tutarları" : ""} aynı veri anında değerlendirildi. Sonuçlar salt okunurdur; hiçbir kayıt değişmez. Eski hareket geçmişi eksikse cari farkların kaynağı ayrıca doğrulanmalıdır.</p>
        <p className="mt-2 text-xs text-muted-foreground">Bu tarama bütün finansal olayları veya banka ekstresini doğrulamaz. Aynı olay birden fazla kontrole takılabilir.</p>
      </section>
      <div className="grid gap-3 lg:grid-cols-2">
        <PartySection result={audit.customers} kind="customers"/>
        <PartySection result={audit.suppliers} kind="suppliers"/>
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Kapanmış kasa oturumları</h2><Count total={audit.cash.total}/></div>
          <p className="text-xs text-muted-foreground">Doğru hesaplanmış ve kayıtlı sayım farkları hata olarak sayılmaz.</p>
          {!audit.cash.rows.length ? <p className="text-sm text-muted-foreground">Kapanış aritmetiğinde tutarsızlık bulunmadı.</p> : <ul className="divide-y divide-border">
            {audit.cash.rows.map(row => <li key={row.id} className="space-y-2 py-3">
              <p className="font-medium">{date.format(row.closedAt)}</p><p className="break-all text-xs text-muted-foreground">Oturum: {row.id}</p>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div><dt className="text-xs text-muted-foreground">Hesaplanan nakit</dt><dd>{money(row.calculated)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Kayıtlı beklenen</dt><dd>{money(row.expected)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Sayılan</dt><dd>{money(row.counted)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Kayıtlı fark</dt><dd>{money(row.difference)}</dd></div>
              </dl>
            </li>)}
          </ul>}
          <ResultLimit total={audit.cash.total}/>
          <Link prefetch={false} href="/cash" className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">Kasaya git</Link>
        </section>
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Kesinleşmiş yevmiye fişleri</h2><Count total={audit.journals.total}/></div>
          {!audit.journals.rows.length ? <p className="text-sm text-muted-foreground">Fiş satırları ve borç/alacak dengesi kontrolünde tutarsızlık bulunmadı.</p> : <ul className="divide-y divide-border">
            {audit.journals.rows.map(row => <li key={row.entryNumber} className="py-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><p className="font-medium">Fiş #{row.entryNumber}</p><p className="text-muted-foreground">{date.format(row.entryDate)}</p></div>
              <p>Borç − alacak: <strong>{money(row.difference)}</strong></p>
              <p className="text-xs text-muted-foreground">{[Number(row.lineCount) < 2 && "Eksik fiş satırı", row.invalidLine && "Geçersiz tutar", row.invalidAccount && "Mağaza kapsamı uyuşmazlığı", !row.difference.isZero() && "Denge farkı"].filter(Boolean).join(" · ")}</p>
            </li>)}
          </ul>}
          <ResultLimit total={audit.journals.total}/>
          <Link prefetch={false} href="/accounting#accounting-journal" className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">Yevmiye kayıtlarına git</Link>
        </section>
      </div>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">İşlem–yevmiye bağlantıları</h2>
          {audit.sources.available ? <Count total={audit.sources.total}/> : <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">Muhasebe etkin değil</span>}
        </div>
        {audit.sources.available ? <>
          <p className="text-sm text-muted-foreground">Muhasebe etkinleştikten ({audit.sources.activatedAt && date.format(audit.sources.activatedAt)}) sonra kaydedilen uygun satış, iade, alış ve gider olayları için aynı mağazada tam olarak bir kesinleşmiş fiş aranır.</p>
          <p className="text-xs text-muted-foreground">Sıfır tutarlı, etkinleşme anındaki ve önceki işlemler; vergi bilgisi eksik alışlar ve özgün kesinleşmiş satış fişi bulunmayan eski iadeler bu kontrolün kapsamı dışındadır. Fişin tutar ve hesap dağılımını doğrulamaz.</p>
          {!audit.sources.rows.length ? <p className="text-sm text-muted-foreground">Kapsamdaki işlemlerin her biri bir kesinleşmiş fişle eşleşiyor.</p> : <ul className="divide-y divide-border">
            {audit.sources.rows.map(row => {
              const source = {
                SALE: { label: "Satış", href: "/sales/history" },
                SALE_RETURN: { label: "Satış iadesi", href: "/sales/history" },
                PURCHASE: { label: "Alış", href: "/purchases" },
                EXPENSE: { label: "Gider", href: "/cash" },
              }[row.sourceType];
              return <li key={row.sourceType + ":" + row.sourceId} className="grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0">
                  <p className="font-semibold">{row.postedCount === 0 ? "Eksik kesinleşmiş fiş" : "Birden fazla kesinleşmiş fiş"} · {source.label}</p>
                  <p className="text-muted-foreground">{date.format(row.createdAt)} · {money(row.amount)} · {row.postedCount} fiş (beklenen 1)</p>
                  <p className="break-all text-xs text-muted-foreground">İşlem kimliği: {row.sourceId}</p>
                </div>
                <Link prefetch={false} href={source.href} className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">İlgili modül</Link>
              </li>;
            })}
          </ul>}
          <ResultLimit total={audit.sources.total}/>
        </> : <p className="text-sm text-muted-foreground">Bu tarama yalnızca etkin muhasebe döneminde anlamlıdır; eşleşme sonucu hesaplanmadı.</p>}
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">İşlem–yevmiye tutar mutabakatı</h2>
          {audit.sourceAmounts.available && audit.sourceAmounts.checked > 0
            ? <Count total={audit.sourceAmounts.total}/>
            : <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">{audit.sourceAmounts.available ? "Doğrulanabilir fiş yok" : "Muhasebe etkin değil"}</span>}
        </div>
        {audit.sourceAmounts.available ? <>
          <p className="text-sm text-muted-foreground">Satış, iade, alış ve giderlerin brüt kaynak tutarı, özgün kesinleşmiş fişindeki ilgili borç ve alacak hesaplarının toplamlarıyla karşılaştırılır. Satış ve iadede maliyet/stok satırları brüt tutara dahil edilmez.</p>
          <p className="text-sm"><strong>{audit.sourceAmounts.checked}</strong> / {audit.sourceAmounts.eligible} kapsam adayı kontrol edildi. {audit.sourceAmounts.eligible - audit.sourceAmounts.checked} adayda tek, özgün ve yapısal olarak geçerli fiş bulunamadı.</p>
          <p className="text-xs text-muted-foreground">Sıfır ve etkinleşme öncesi/anındaki işlemler, vergi üst bilgisi eksik alışlar, özgün satış fişi bulunmayan iadeler ve ödeme kanalı bilinmeyen giderler kapsam dışıdır. Tek tek KDV, maliyet ve ödeme dağılımı doğrulanmaz.</p>
          {!audit.sourceAmounts.rows.length && audit.sourceAmounts.checked > 0 ? <p className="text-sm text-muted-foreground">Kontrol edilen fişlerde brüt tutar farkı bulunmadı.</p> : <ul className="divide-y divide-border">
            {audit.sourceAmounts.rows.map(row => {
              const source = {
                SALE: { label: "Satış", href: "/sales/history" },
                SALE_RETURN: { label: "Satış iadesi", href: "/sales/history" },
                PURCHASE: { label: "Alış", href: "/purchases" },
                EXPENSE: { label: "Gider", href: "/cash" },
              }[row.sourceType];
              return <li key={row.sourceType + ":" + row.sourceId} className="space-y-2 py-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="font-semibold">Brüt tutar farkı · {source.label}</p>
                  <p className="text-muted-foreground">Fiş #{row.entryNumber} · {date.format(row.createdAt)}</p>
                </div>
                <p className="break-all text-xs text-muted-foreground">İşlem kimliği: {row.sourceId}</p>
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div><dt className="text-xs text-muted-foreground">Kaynak tutarı</dt><dd className="font-medium">{money(row.sourceAmount)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Fişte brüt borç</dt><dd>{money(row.grossDebit)}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Fişte brüt alacak</dt><dd>{money(row.grossCredit)}</dd></div>
                </dl>
                <Link prefetch={false} href={source.href} className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline">İlgili modül</Link>
              </li>;
            })}
          </ul>}
          <ResultLimit total={audit.sourceAmounts.total}/>
        </> : <p className="text-sm text-muted-foreground">Etkin muhasebe dönemine geçiş yapılmadığı için tutar karşılaştırması hesaplanmadı.</p>}
      </section>
      <section className="space-y-2 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Mağaza bağlantı bütünlüğü</h2><Count total={scopeTotal}/></div>
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div><dt className="text-muted-foreground">Müşteri hareketi</dt><dd className="font-semibold">{audit.scope.customerEntries}</dd></div>
          <div><dt className="text-muted-foreground">Tedarikçi hareketi</dt><dd className="font-semibold">{audit.scope.supplierEntries}</dd></div>
          <div><dt className="text-muted-foreground">Kasa hareketi</dt><dd className="font-semibold">{audit.scope.cashMovements}</dd></div>
        </dl>
        {scopeTotal > 0 && <p className="text-sm">Bağlantı kapsamı uyuşmazlığı var. Başka işletmenin verileri gösterilmez; teknik destekle inceleyin.</p>}
      </section>
      <nav className="flex flex-wrap gap-2" aria-label="Diğer denetimler">
        <Link prefetch={false} href="/purchases?duplicateReview=1#duplicate-review" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Mükerrer fatura incelemesi</Link>
        <Link prefetch={false} href="/accounting/pos-reconciliation" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">POS mutabakat önizlemesi</Link>
        <Link prefetch={false} href="/accounting" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Stok ve muhasebe mutabakatı</Link>
      </nav>
    </div>
  </main>;
}
