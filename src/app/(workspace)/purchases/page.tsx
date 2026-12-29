import Link from "next/link";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import PurchaseForm from "./purchase-form";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

type Props = {
  searchParams: Promise<{ page?: string | string[]; error?: string | string[]; created?: string | string[]; order?: string }>;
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
  const purchaseScope = `akilli-bakkal:purchase:${user.storeId}:${user.id}`;
  const params = await searchParams;
  const order = typeof params.order === "string" && params.order ? await prisma.procurementOrder.findFirst({ where: {
    id: params.order, storeId: user.storeId, status: { in: ["APPROVED", "PARTIAL"] }, supplier: { active: true },
  }, select: { id: true, supplierId: true, reference: true,
    lines: { include: { product: { select: {
      id: true, name: true, unit: true, purchasePrice: true, active: true,
      packages: { where: { storeId: user.storeId, active: true }, select: {
        id: true, name: true, baseQuantity: true,
      } },
    } } } } } }) : null;
  const openLines = order?.lines.filter(line => line.quantity.gt(line.received)) ?? [];
  const deliverable = openLines.filter(line => line.product.active && line.product.unit === line.unit);
  const requestedPage = Number.parseInt(first(params.page), 10);
  const page = Number.isFinite(requestedPage) ? Math.max(1, requestedPage) : 1;
  const createdId = first(params.created);
  const [suppliers, purchases, count, createdPurchase] = await Promise.all([
    prisma.supplier.findMany({
      where: { storeId: user.storeId, active: true, id: order?.supplierId },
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
    createdId && createdId.length <= 200 ? prisma.purchase.findFirst({
      where: { id: createdId, storeId: user.storeId, userId: user.id },
      select: { id: true, idempotencyKey: true, procurementReceipt: { select: { orderId: true } } },
    }) : null,
  ]);
  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const errorMessages: Record<string, string> = {
    orderInvoice: "Bu fatura numarası aynı sipariş için daha önce kaydedildi. Teslim kayıtlarını kontrol edin.",
    packageQuantity: "Ambalaj adedi sıfırdan büyük tam sayı olmalıdır; temel birim miktarını doğrudan da girebilirsiniz.",
    openingValuation: "Ürünün stok açılış değerlemesi tamamlanmadan alış faturası kaydedilemez.",
    closedPeriod: "Fatura tarihi kapalı muhasebe döneminde. Kayıt oluşturulmadı.",
    validation: "Fatura bilgilerini kontrol edin.",
    subscription: "Alış kaydı için etkin abonelik ve uygun paket gerekiyor. Önceki işlem anahtarı korunur.",
    accountingTransition: "Muhasebe geçişi devam ediyor. Alış faturası kaydı geçici olarak durduruldu. Mağaza yöneticinize başvurun.",
    date: "Fatura ve vade tarihlerini kontrol edin.",
    tax: "Tüm ürünlerin KDV ve iskonto bilgilerini kontrol edin.",
    duplicate: "Bu işlem anahtarı farklı bir fatura için kullanılmış.",

    supplier: "Tedarikçi bulunamadı veya arşivlenmiş.",
    order: "Sipariş bulunamadı veya teslim almaya açık değil.",
    orderQuantity: "Ürün siparişte yok veya miktar açık teslim miktarını aşıyor.",
    products: "Ürünlerden biri bulunamadı veya satış dışı.",
    quantity: "Adet ürünlerde küsuratlı miktar kullanılamaz.",
    total: "Fatura toplamı geçersiz veya izin verilen sınırı aşıyor.",
    payment: "Ödeme tutarını ve ödeme kanalını kontrol edin.",
    stock: "Stok miktarı üst sınırını aşar.",
    balance: "Tedarikçi bakiyesi üst sınırını aşar.",
    session: "Kasa üzerinden ödeme yapmak için önce kasa oturumu açın.",
  };

  return (
    <main data-ui-page="business" className="mx-auto min-h-screen max-w-7xl min-w-0 space-y-4 bg-background px-3 py-5 text-foreground [overflow-wrap:anywhere] [&_input]:min-w-0 [&_select]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Alış faturaları</h1>
          <p className="mt-2 text-sm text-gray-600">
            Fatura kaydı stokları artırır, maliyetleri günceller ve tedarikçi ekstresine işler.
          </p>
        </div>
        <nav aria-label="Satın alma kısayolları" className="flex flex-wrap gap-2 text-sm font-medium">
          <Link href="/purchases/orders" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Siparişler</Link>
          <a href="#purchase-history" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Fatura geçmişi</a>
          <Link href="/suppliers" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Tedarikçi hesapları</Link>
        </nav>
      </header>

      {params.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {errorMessages[first(params.error)] || "İşlem tamamlanamadı."}
        </p>
      )}
      {createdPurchase && (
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
        params.order && !order ? <p role="alert">Sipariş teslim almaya açık değil.</p> : <>
          {order && <section className="space-y-2 rounded-xl border border-border bg-card p-4">
            <h2 className="font-semibold">Teslim al: {order.reference}</h2>
            <p>Kısmi teslim için miktarı azaltın veya gelmeyen kalemi formdan kaldırın.</p>
            {deliverable.length !== openLines.length && <p role="alert">Pasif veya birimi değişmiş ürünler faturaya eklenmedi.</p>}
            <ul className="divide-y divide-border text-sm tabular-nums">{openLines.map(line => <li key={line.productId} className="py-2">
              {line.product.name}: {line.quantity.minus(line.received).toString()} temel birim bekliyor
            </li>)}</ul>
          </section>}
          <PurchaseForm
            key={`${purchaseScope}:${order?.id ?? createdPurchase?.id ?? "standalone"}`}
            draftScope={order ? undefined : purchaseScope}
            confirmedRequestKey={createdPurchase?.procurementReceipt ? null : createdPurchase?.idempotencyKey}
            suppliers={suppliers}
            order={order ? {
              id: order.id,
              supplierId: order.supplierId,
              lines: deliverable.map(line => ({
                product: {
                  id: line.product.id,
                  name: line.product.name,
                  unit: line.product.unit,
                  purchasePrice: line.product.purchasePrice.toNumber(),
                  packages: line.product.packages.map(pack => ({
                    id: pack.id,
                    name: pack.name,
                    factor: pack.baseQuantity.toString(),
                  })),
                },
                remaining: line.quantity.minus(line.received).toString(),
              })),
            } : undefined}
          />
        </>
      )}

      <section id="purchase-history" className="scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card">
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
          <div role="region" aria-label="Son alış faturaları" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700">
            <table className="w-full min-w-[1200px] text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th scope="col" className="px-3 py-3">Fatura tarihi</th>
                  <th scope="col" className="px-3 py-3">Vade tarihi</th>
                  <th scope="col" className="px-3 py-3">Fatura</th>
                  <th scope="col" className="px-3 py-3">Tedarikçi</th>
                  <th scope="col" className="px-3 py-3">Ürün</th>
                  <th scope="col" className="px-3 py-3 text-right">Net bedel</th>
                  <th scope="col" className="px-3 py-3 text-right">KDV</th>
                  <th scope="col" className="px-3 py-3 text-right">Toplam</th>
                  <th scope="col" className="px-3 py-3 text-right">İlk ödeme</th>
                  <th scope="col" className="px-3 py-3 text-right">İlk kalan borç</th>
                  <th scope="col" className="px-3 py-3">İlk ödeme durumu</th>
                  <th scope="col" className="px-3 py-3">Kaydeden</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {purchases.map((purchase) => (
                  <tr key={purchase.id}>
                    <td className="whitespace-nowrap px-3 py-3">
                      {invoiceDateLabel(purchase.invoiceDate)}
                      <p className="mt-1 text-xs text-gray-500">
                        Kayıt: {invoiceDateLabel(purchase.createdAt)}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {invoiceDateLabel(purchase.dueDate)}
                    </td>
                    <td className="px-3 py-3">
                      {purchase.invoiceNumber || "—"}
                      {purchase.netAmount === null && (
                        <p className="mt-1 text-xs text-amber-700">
                          Eski kayıt · KDV bilgisi yok
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3">{purchase.supplier.name}</td>
                    <td className="px-3 py-3">{purchase.items.length} kalem</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {purchase.netAmount !== null ? money(purchase.netAmount) : "—"}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {purchase.vatAmount !== null ? money(purchase.vatAmount) : "—"}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(purchase.total)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{money(purchase.paidAmount)}</td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums">
                      {money(purchase.total.minus(purchase.paidAmount))}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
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
                    <td className="px-3 py-3">{purchase.user.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-gray-100 px-3 py-3 text-sm">
          {page <= 1 ? <span aria-disabled="true" className="text-gray-500">Önceki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/purchases?page=${page - 1}`}>Önceki</Link>}
          <span className="text-gray-500">Sayfa {page} / {pageCount}</span>
          {page >= pageCount ? <span aria-disabled="true" className="text-gray-500">Sonraki</span> : <Link className="inline-flex min-h-10 items-center font-medium text-emerald-700 hover:underline" href={`/purchases?page=${page + 1}`}>Sonraki</Link>}
        </div>
      </section>
    </main>
  );
}
