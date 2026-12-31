import Link from "next/link";
import type { DuplicatePurchaseReview } from "@/lib/purchase-duplicate-review";
import { PURCHASE_REVIEW_LIMIT, PURCHASE_REVIEW_MAX_DAYS, purchaseReviewHistoryHref } from "@/lib/purchase-review-range";

export default function DuplicateReview({ from, to, review }: {
  from: string; to: string; review: DuplicatePurchaseReview | null;
}) {
  return (
    <section id="duplicate-review" aria-labelledby="duplicate-review-heading" className="scroll-mt-24 space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="duplicate-review-heading" className="text-lg font-semibold">Mükerrer fatura incelemesi</h2>
          <p className="mt-1 text-sm text-muted-foreground">Aynı tedarikçi, belge tarihi ve büyük/küçük harf duyarsız fatura numarasıyla birden fazla kaydı olan aday gruplar. Yalnız sipariş teslimlerinden oluşan gruplar gösterilmez.</p>
        </div>
        <Link prefetch={false} href="/purchases#purchase-history" className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">İncelemeyi kapat</Link>
      </div>
      <form action="/purchases#duplicate-review" method="get" aria-label="Mükerrer fatura tarih aralığı" className="grid gap-3 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <input type="hidden" name="duplicateReview" value="1" />
        <label className="min-w-0 text-sm font-medium">Belge başlangıç tarihi
          <input required type="date" name="reviewFrom" defaultValue={from} className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-background px-2" />
        </label>
        <label className="min-w-0 text-sm font-medium">Belge bitiş tarihi
          <input required type="date" name="reviewTo" defaultValue={to} className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-background px-2" />
        </label>
        <button type="submit" className="min-h-11 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800">İncele</button>
      </form>
      {review === null ? <p role="alert" className="rounded-lg border border-red-300 p-3 text-sm text-red-700">En fazla {PURCHASE_REVIEW_MAX_DAYS} günlük geçerli bir belge tarihi aralığı seçin.</p> :
        review.groups.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Bu aralıkta inceleme gerektiren aday grup bulunamadı.</p> :
          <>
            <p className="text-sm font-medium">Gösterilen aday grup: {review.groups.length}{review.hasMore ? " (ilk " + PURCHASE_REVIEW_LIMIT + " grup; daha fazlası için aralığı daraltın)" : ""}</p>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {review.groups.map(group => <li key={JSON.stringify([group.supplierId, group.invoiceDate, group.invoiceNumber])} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold break-words">{group.supplierName} · {group.invoiceNumber}</p>
                  <p className="text-xs text-muted-foreground">{group.invoiceDate.split("-").reverse().join(".")} · Toplam {group.count} kayıt · {group.standalone} bağımsız alış · {group.procurement} sipariş teslimi</p>
                </div>
                <Link prefetch={false} href={purchaseReviewHistoryHref(group.supplierId, group.invoiceDate)} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">Tedarikçi ve gün geçmişi</Link>
              </li>)}
            </ul>
          </>}
      <p className="text-xs text-muted-foreground">En fazla {PURCHASE_REVIEW_MAX_DAYS} gün ve ilk {PURCHASE_REVIEW_LIMIT} grup incelenir. Tarihsiz veya numarasız belgeler kapsam dışıdır. Bu, kesin mükerrer kayıt tespiti değildir; belgeyi, ödemeyi ve stok hareketlerini kontrol edin. Hiçbir kayıt değiştirilmez veya silinmez.</p>
    </section>
  );
}
