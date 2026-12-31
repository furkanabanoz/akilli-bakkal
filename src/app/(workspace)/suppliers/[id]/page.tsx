import { submitSupplierReturn } from "./return-action";
import { supplierPerformance } from "@/lib/supplier-performance";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import RecoverablePaymentForm from "@/components/recoverable-payment-form";
import { paymentStorageKey, type TillBoundPaymentScope } from "@/lib/payment-recovery";
import { prisma } from "@/lib/prisma";
import {
  archiveSupplier,
  recordSupplierPayment,
  updateSupplier,
} from "../actions";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returned?: string; purchasePage?: string | string[]; payment?: string; updated?: string; archived?: string; error?: string }>;
};

const PURCHASE_PAGE_SIZE = 20;
const unitLabels: Record<string, string> = {
  PIECE: "adet",
  KG: "kg",
  GRAM: "gram",
  LITER: "litre",
  METER: "metre",
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

export default async function SupplierDetailPage({ params, searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/suppliers");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const requestedPage = Number.parseInt(first(query.purchasePage), 10);
  const purchasePage =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const [supplier, purchaseTotals, ledgerTotals, purchases, purchaseCount, activePaymentTill] =
    await Promise.all([
      prisma.supplier.findFirst({
        where: { id, storeId: user.storeId },
        include: {
          ledgerEntries: {
            where: { storeId: user.storeId },
            include: { purchase: { select: { invoiceNumber: true } } },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
        },
      }),
      prisma.purchase.aggregate({
        where: { storeId: user.storeId, supplierId: id },
        _sum: { total: true },
      }),
      prisma.supplierLedgerEntry.groupBy({
        by: ["type"],
        where: { storeId: user.storeId, supplierId: id },
        _sum: { amount: true },
      }),
      prisma.purchase.findMany({
        where: { storeId: user.storeId, supplierId: id },
        include: {
          items: {
            select: {
              id: true,
              productName: true,
              netAmount: true, vatAmount: true,
              supplierReturns: { where: { storeId: user.storeId }, select: { returnQuantity: true } },
              quantity: true,
              unit: true,
              unitCost: true,
              lineTotal: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (purchasePage - 1) * PURCHASE_PAGE_SIZE,
        take: PURCHASE_PAGE_SIZE,
      }),
      prisma.purchase.count({ where: { storeId: user.storeId, supplierId: id } }),
      prisma.cashSession.findFirst({ where: { storeId: user.storeId, closedAt: null }, select: { id: true } }),
    ]);
  if (!supplier) notFound();
  const performance = supplierPerformance(await prisma.procurementOrder.findMany({
    where: { storeId: user.storeId, supplierId: id, status: "RECEIVED" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
    select: { approvedAt: true, expectedAt: true, receipts: {
      where: { purchase: { storeId: user.storeId, supplierId: id } },
      select: { purchase: { select: { createdAt: true } } },
    } },
  }));
  const purchasePageCount = Math.max(
    1,
    Math.ceil(purchaseCount / PURCHASE_PAGE_SIZE),
  );
  const paymentTotal = Math.abs(
    Number(
      ledgerTotals.find((entry) => entry.type === "PAYMENT")?._sum.amount ?? 0,
    ),
  );

  const paymentScope: TillBoundPaymentScope = {
    cashSessionId: activePaymentTill?.id ?? null,
    storeId: user.storeId, userId: user.id, targetId: supplier.id, operation: "SUPPLIER_PAYMENT",
  };

  return (
    <main data-ui-page="business" className="mx-auto min-h-screen max-w-5xl min-w-0 space-y-4 px-3 py-5 [overflow-wrap:anywhere] [&_input]:min-w-0 [&_select]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full sm:px-6 lg:px-8">
      <header className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(14rem,1fr)] sm:items-stretch sm:p-5">
        <div className="min-w-0">
          <Link href="/suppliers" className="inline-flex min-h-9 items-center text-sm font-medium text-emerald-700 hover:underline">
            ← Tedarikçiler
          </Link>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{supplier.name}</h1>
          {query.returned && <p role={query.returned === "ok" ? "status" : "alert"}>
            {query.returned === "ok" ? "İade kayıtlı. Stok ve cari hesap hareketlerini kontrol edebilirsiniz."
              : query.returned === "duplicate" ? "Bu belge numarası aynı kalemde farklı miktarla kullanılmış."
              : query.returned === "stock" ? "Mevcut stok iadeye yetmiyor."
              : query.returned === "positionOffset" ? "İadeden önce bu alışa bağlı cari mahsubu muhasebeden tersleyin."
              : "İade kaydedilmedi. Miktarı, ürün birimini, değerlemeyi ve muhasebe kayıtlarını kontrol edin."}
          </p>}
          <p className="mt-1 text-sm text-gray-600">
            {supplier.phone && <a className="inline-block py-1 underline underline-offset-4" href={`tel:${supplier.phone}`}>{supplier.phone}</a>}
            {supplier.phone && supplier.email && " · "}
            {supplier.email && <a className="inline-block py-1 underline underline-offset-4" href={`mailto:${supplier.email}`}>{supplier.email}</a>}
            {!supplier.phone && !supplier.email && "İletişim bilgisi eklenmedi"}
            {!supplier.active && " · Arşivlendi"}
          </p>
        </div>
        <section aria-label="Cari bakiye" className="rounded-xl bg-[#10382e] p-4 text-[#effbf4] sm:p-5">
          <p className="text-sm font-medium text-[#c2e0d0]">{supplier.balance.lt(0) ? "Tedarikçiden alacak" : supplier.balance.gt(0) ? "Tedarikçiye borç" : "Açık bakiye yok"}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{money(supplier.balance.abs())}</p>
        </section>
      </header>
      <nav aria-label="Cari hesap işlemleri" className="flex flex-wrap gap-2 text-sm font-semibold">
        <a href="#odeme" className="rounded-lg bg-emerald-700 px-4 py-2.5 text-white hover:bg-emerald-800">Ödeme kaydet</a>
        <a href="#bilgiler" className="rounded-lg border px-3 py-2.5 hover:underline">Bilgileri düzenle</a>
        <a href="#ekstre" className="rounded-lg border px-4 py-2.5 hover:underline">Hesap ekstresi</a>
        <a href="#alislar" className="rounded-lg border px-4 py-2.5 hover:underline">Alış geçmişi</a>
      </nav>

      {query.updated && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          Tedarikçi bilgileri güncellendi.
        </p>
      )}
      {query.archived && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          Tedarikçi arşivlendi; alış ve ödeme geçmişi korundu.
        </p>
      )}
      {query.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {query.error === "balance"
            ? "Ödeme tutarı kalan borcu aşamaz."
            : "İşlem tamamlanamadı. Bilgileri kontrol edip tekrar deneyin."}
        </p>
      )}

      <section aria-label="Tedarik toplamları" className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
        <article className="bg-card p-4">
          <p className="text-sm text-gray-500">Toplam alış</p>
          <p className="mt-2 text-xl font-bold tabular-nums">
            {money(purchaseTotals._sum.total ?? 0)}
          </p>
        </article>
        <article className="bg-card p-4">
          <p className="text-sm text-gray-500">Toplam ödeme</p>
          <p className="mt-2 text-xl font-bold tabular-nums">
            {money(paymentTotal)}
          </p>
        </article>
      </section>
      <section className="space-y-1 rounded-xl border border-border bg-card p-4 text-sm">
        <h2 className="font-semibold">Teslim performansı</h2>
        <p className="text-muted-foreground">Son 100 tamamlanan sipariş</p>
        <p>Onaydan son fatura kaydına ortalama süre: {performance.averageDays === null
          ? "Veri yok" : performance.averageDays.toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " gün (" + performance.timed + " sipariş)"}</p>
        <p>Beklenen tarihe kadar kaydedilen: {performance.dated
          ? performance.onTime + " / " + performance.dated + " tarihli sipariş"
          : "Karşılaştırılabilir kayıt yok"}</p>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <form action={updateSupplier} className="space-y-3 rounded-2xl border border-gray-200 bg-white p-5">
          <h2 id="bilgiler" tabIndex={-1} className="scroll-mt-24 font-semibold">Tedarikçi bilgileri</h2>
          <input type="hidden" name="supplierId" value={supplier.id} />
          <label className="block min-w-0 text-sm font-medium">
            Tedarikçi adı
            <input
              name="name"
              required
              minLength={2}
              maxLength={100}
              defaultValue={supplier.name}
              aria-label="Tedarikçi adı"
              className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block min-w-0 text-sm font-medium">
            Telefon <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
            <input
              name="phone" type="tel"
              maxLength={30}
              defaultValue={supplier.phone ?? ""}
              aria-label="Telefon"
              className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
            />
          </label>
          <label className="block min-w-0 text-sm font-medium">
            E-posta <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
            <input
              name="email"
              type="email"
              maxLength={254}
              defaultValue={supplier.email ?? ""}
              aria-label="E-posta"
              className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
            />
          </label>
          <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">
            Bilgileri güncelle
          </button>
        </form>

        <div className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5">
          <RecoverablePaymentForm key={paymentStorageKey(paymentScope)} scope={paymentScope} action={recordSupplierPayment} className="space-y-3">
            <h2 tabIndex={-1} id="odeme" className="scroll-mt-24 font-semibold">Borç ödemesi kaydet</h2>
            <label className="block text-sm">Alış belgesi kimliği (isteğe bağlı)
              <input name="documentId" maxLength={128} className="mt-1 block w-full rounded-lg border px-3 py-2" />
            </label>
            {query.error === "document" && <p role="alert" className="text-sm text-red-700">Belge açık değil veya bu cariye ait değil.</p>}
            <label className="block text-sm">
              Tutar
              <input
                name="amount"
                required
                inputMode="decimal"
                placeholder="0,00"
                className="mt-1 w-full rounded-lg border px-3 py-2.5"
              />
            </label>
            <label className="block text-sm">
              Ödeme yöntemi
              <select name="method" className="mt-1 w-full rounded-lg border px-3 py-2.5">
                <option value="CASH">Nakit</option>
                <option value="BANK_TRANSFER">Banka transferi</option>
                <option value="DEBIT_CARD">Banka kartı</option>
                <option value="CREDIT_CARD">Kredi kartı</option>
              </select>
            </label>
            <label className="block min-w-0 text-sm font-medium">
              Açıklama <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
              <input
                name="note"
                maxLength={300}
                aria-label="İşlem açıklaması" className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm"
              />
            </label>
            <button className="rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-semibold text-white">
              Ödemeyi kaydet
            </button>
          </RecoverablePaymentForm>
          {supplier.active && (
            <form action={archiveSupplier}>
              <input type="hidden" name="supplierId" value={supplier.id} />
              <button className="text-sm font-medium text-red-700 hover:underline">
                Tedarikçiyi arşivle
              </button>
            </form>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-5">
          <h2 tabIndex={-1} id="alislar" className="scroll-mt-24 font-semibold">Alış geçmişi ({purchaseCount})</h2>
          <p className="mt-1 text-sm text-gray-500">
            Fatura tarihi, alınan ürünler, miktarlar ve birim alış maliyetleri.
          </p>
        </div>
        {purchases.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">
            Bu tedarikçi için alış faturası bulunmuyor.
          </p>
        ) : (
          <div role="region" aria-label="Alış geçmişi" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th scope="col" className="px-3 py-3">Tarih / fatura</th>
                  <th scope="col" className="px-3 py-3">Ürünler</th>
                  <th scope="col" className="px-3 py-3 text-right">Fatura toplamı</th>
                  <th scope="col" className="px-3 py-3 text-right">İlk ödeme</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {purchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td className="whitespace-nowrap px-3 py-3">
                      {purchase.createdAt.toLocaleString("tr-TR")}
                      <span className="mt-1 block text-xs text-gray-500">
                        {purchase.invoiceNumber || "Fatura numarası yok"}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <ul className="space-y-1">
                        {purchase.items.map((item) => {
                          const left = item.supplierReturns.reduce((q, row) => q.minus(row.returnQuantity ?? 0), item.quantity);
                          return (
                          <li key={item.id}>
                            {item.productName} · {Number(item.quantity).toLocaleString("tr-TR")} {unitLabels[item.unit] ?? item.unit} × {money(item.unitCost)}
                            {item.netAmount === null || item.vatAmount === null ? <small> · KDV ayrımı yok</small>
                              : left.lte(0) ? <small> · Tamamı iade edildi</small> :
                              <details className="my-1">
                                <summary className="cursor-pointer py-2 underline">İade et · Kalan {left.toString()} {unitLabels[item.unit] ?? item.unit}</summary>
                                <form action={submitSupplierReturn.bind(null, supplier.id, item.id)} className="grid gap-2 rounded border p-3">
                                  <label>İade belge no <input className="mt-1 block min-h-10 w-full rounded-lg border px-2" name="reference" required maxLength={100} /></label>
                                  <label>Temel birim miktarı <input className="mt-1 block min-h-10 w-full rounded-lg border px-2" name="quantity" required inputMode="decimal" /></label>
                                  <label><input type="checkbox" name="confirm" required value="yes" /> Stok ve borç azalacak. Kasaya para girişi yapılmayacak.</label>
                                  <button className="rounded border p-2">İadeyi kaydet</button>
                                </form>
                              </details>}
                          </li>
                        );})}
                      </ul>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">
                      {money(purchase.total)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {money(purchase.paidAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {purchasePageCount > 1 && (
          <div className="flex items-center justify-between border-t border-gray-100 px-3 py-3 text-sm">
            {purchasePage <= 1 ? <span aria-disabled="true" className="text-gray-500">Önceki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/suppliers/${supplier.id}?purchasePage=${purchasePage - 1}`}>Önceki</Link>}
            <span className="text-gray-500">
              Sayfa {purchasePage} / {purchasePageCount}
            </span>
            {purchasePage >= purchasePageCount ? <span aria-disabled="true" className="text-gray-500">Sonraki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/suppliers/${supplier.id}?purchasePage=${purchasePage + 1}`}>Sonraki</Link>}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-5">
          <h2 tabIndex={-1} id="ekstre" className="scroll-mt-24 font-semibold">Hesap ekstresi</h2>
          <p className="mt-1 text-sm text-gray-500">Son 100 değiştirilemez hareket</p>
          <form action={`/suppliers/${encodeURIComponent(id)}/statement`} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm">Başlangıç <input name="from" type="date" required className="mt-1 block min-h-10 rounded-lg border px-2" /></label>
            <label className="text-sm">Bitiş <input name="to" type="date" required className="mt-1 block min-h-10 rounded-lg border px-2" /></label>
            <button type="submit" className="min-h-10 rounded-lg border px-3 py-2 text-sm">CSV indir</button>
          </form>
        </div>
        {supplier.ledgerEntries.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">Henüz hareket yok.</p>
        ) : (
          <div role="region" aria-label="Hesap ekstresi" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th scope="col" className="px-3 py-3">Tarih</th>
                  <th scope="col" className="px-3 py-3">İşlem</th>
                  <th scope="col" className="px-3 py-3">Belge / açıklama</th>
                  <th scope="col" className="px-3 py-3 text-right">Değişim</th>
                  <th scope="col" className="px-3 py-3 text-right">Bakiye</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {supplier.ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap px-3 py-3">
                      {entry.createdAt.toLocaleString("tr-TR")}
                    </td>
                    <td className="px-3 py-3">
                      {entry.type === "OFFSET" ? "Mahsup / sınıflandırma" : entry.type === "OPENING" ? "Devir farkı" : entry.type === "PURCHASE_RETURN" ? "Alış iadesi" : entry.type === "PURCHASE" ? "Alış faturası" : "Borç ödemesi"}
                    </td>
                    <td className="px-3 py-3">
                      {entry.type === "PURCHASE_RETURN" ? entry.note : entry.purchase?.invoiceNumber || entry.note || "—"}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {money(entry.amount)}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">
                      {money(entry.balanceAfter)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
