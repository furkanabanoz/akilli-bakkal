import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import PurchaseForm from "./purchase-form";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

type Props = {
  searchParams: Promise<{ page?: string | string[]; error?: string | string[]; created?: string | string[] }>;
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

function invoiceDateLabel(value: Date | null) {
  return value
    ? value.toLocaleDateString("tr-TR", { timeZone: "UTC" })
    : "—";
}

export default async function PurchasesPage({ searchParams }: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/purchases");
  const params = await searchParams;
  const requestedPage = Number.parseInt(first(params.page), 10);
  const page = Number.isFinite(requestedPage) ? Math.max(1, requestedPage) : 1;
  const [suppliers, purchases, count] = await Promise.all([
    prisma.supplier.findMany({
      where: { storeId: user.storeId, active: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.purchase.findMany({
      where: { storeId: user.storeId },
      include: {
        supplier: { select: { name: true } },
        user: { select: { name: true } },
        items: { select: { id: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.purchase.count({ where: { storeId: user.storeId } }),
  ]);
  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const errorMessages: Record<string, string> = {
    openingValuation: "Ürünün stok açılış değerlemesi tamamlanmadan alış faturası kaydedilemez.",
    validation: "Fatura bilgilerini kontrol edin.",
    accountingTransition: "Muhasebe geçişi devam ediyor. Alış faturası kaydı geçici olarak durduruldu. Mağaza yöneticinize başvurun.",
    date: "Fatura ve vade tarihlerini kontrol edin.",
    tax: "Tüm ürünlerin KDV ve iskonto bilgilerini kontrol edin.",
    duplicate: "Bu işlem anahtarı farklı bir fatura için kullanılmış.",

    supplier: "Tedarikçi bulunamadı veya arşivlenmiş.",
    products: "Ürünlerden biri bulunamadı veya satış dışı.",
    quantity: "Adet ürünlerde küsuratlı miktar kullanılamaz.",
    total: "Fatura toplamı geçersiz veya izin verilen sınırı aşıyor.",
    payment: "Ödeme tutarını ve ödeme kanalını kontrol edin.",
    stock: "Stok miktarı üst sınırını aşar.",
    balance: "Tedarikçi bakiyesi üst sınırını aşar.",
    session: "Kasa üzerinden ödeme yapmak için önce kasa oturumu açın.",
  };

  return (
    <main className="mx-auto min-h-screen max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-emerald-700">Alış</p>
          <h1 className="mt-1 text-3xl font-bold text-gray-950">Alış faturaları</h1>
          <p className="mt-2 text-sm text-gray-600">
            Fatura kaydı stokları artırır, maliyetleri günceller ve tedarikçi ekstresine işler.
          </p>
        </div>
        <Link href="/suppliers" className="text-sm font-semibold text-emerald-700 hover:underline">
          Tedarikçi hesapları
        </Link>
      </header>

      {params.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {errorMessages[first(params.error)] || "İşlem tamamlanamadı."}
        </p>
      )}
      {params.created && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          Alış faturası kaydedildi. Stok ve tedarikçi bakiyesi güncellendi.
        </p>
      )}
      {suppliers.length === 0 ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          Alış faturası oluşturmak için önce{" "}
          <Link href="/suppliers" className="font-semibold underline">tedarikçi ekleyin</Link>.
        </section>
      ) : (
        <PurchaseForm suppliers={suppliers} />
      )}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-100 p-5">
          <h2 className="font-semibold">Son alış faturaları ({count})</h2>
          <p className="mt-1 text-xs text-gray-500">
            Ödeme bilgileri fatura oluşturulduğu andaki durumu gösterir.
            Güncel borç için tedarikçi hesabını inceleyin.
          </p>
        </div>
        {purchases.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-500">Henüz alış faturası yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1200px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-5 py-3">Fatura tarihi</th>
                  <th className="px-5 py-3">Vade tarihi</th>
                  <th className="px-5 py-3">Fatura</th>
                  <th className="px-5 py-3">Tedarikçi</th>
                  <th className="px-5 py-3">Ürün</th>
                  <th className="px-5 py-3 text-right">Net bedel</th>
                  <th className="px-5 py-3 text-right">KDV</th>
                  <th className="px-5 py-3 text-right">Toplam</th>
                  <th className="px-5 py-3 text-right">İlk ödeme</th>
                  <th className="px-5 py-3 text-right">İlk kalan borç</th>
                  <th className="px-5 py-3">İlk ödeme durumu</th>
                  <th className="px-5 py-3">Kaydeden</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {purchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td className="whitespace-nowrap px-5 py-4">
                      {invoiceDateLabel(purchase.invoiceDate)}
                      <p className="mt-1 text-xs text-gray-500">
                        Kayıt: {invoiceDateLabel(purchase.createdAt)}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      {invoiceDateLabel(purchase.dueDate)}
                    </td>
                    <td className="px-5 py-4">
                      {purchase.invoiceNumber || "—"}
                      {purchase.netAmount === null && (
                        <p className="mt-1 text-xs text-amber-700">
                          Eski kayıt · KDV bilgisi yok
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-4">{purchase.supplier.name}</td>
                    <td className="px-5 py-4">{purchase.items.length} kalem</td>
                    <td className="px-5 py-4 text-right tabular-nums">
                      {purchase.netAmount !== null ? money(purchase.netAmount) : "—"}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums">
                      {purchase.vatAmount !== null ? money(purchase.vatAmount) : "—"}
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums">{money(purchase.total)}</td>
                    <td className="px-5 py-4 text-right tabular-nums">{money(purchase.paidAmount)}</td>
                    <td className="px-5 py-4 text-right font-medium tabular-nums">
                      {money(purchase.total.minus(purchase.paidAmount))}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <span className={
                        purchase.paidAmount.gte(purchase.total)
                          ? "rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-800"
                          : "rounded-full bg-amber-50 px-3 py-1 text-xs text-amber-800"
                      }>
                        {purchase.paidAmount.gte(purchase.total)
                          ? "Tam ödendi"
                          : purchase.paidAmount.eq(0)
                            ? "Vadeli"
                            : "Kısmi ödeme"}
                      </span>
                    </td>
                    <td className="px-5 py-4">{purchase.user.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3 text-sm">
          <Link aria-disabled={page <= 1} className={page <= 1 ? "pointer-events-none text-gray-300" : "text-emerald-700"} href={`/purchases?page=${page - 1}`}>Önceki</Link>
          <span className="text-gray-500">Sayfa {page} / {pageCount}</span>
          <Link aria-disabled={page >= pageCount} className={page >= pageCount ? "pointer-events-none text-gray-300" : "text-emerald-700"} href={`/purchases?page=${page + 1}`}>Sonraki</Link>
        </div>
      </section>
    </main>
  );
}
