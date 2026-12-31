import Link from "next/link";
import { ChevronDown, Plus, Search } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { formatQty } from "@/lib/product-labels";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import PurchaseForm from "./purchase-form";
import DuplicateReview from "./duplicate-review";
import { loadDuplicatePurchaseReview } from "@/lib/purchase-duplicate-review";
import { purchaseReviewFilters } from "@/lib/purchase-review-range";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;

type Props = {
  searchParams: Promise<{ page?: string | string[]; error?: string | string[]; created?: string | string[]; order?: string; q?: string | string[]; from?: string | string[]; to?: string | string[]; historySupplier?: string | string[]; duplicateReview?: string | string[]; reviewFrom?: string | string[]; reviewTo?: string | string[] }>;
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

function amount(value: unknown, precision = 2) {
  return value == null ? "—" : Number(value).toLocaleString("tr-TR", {
    style: "currency", currency: "TRY", maximumFractionDigits: precision,
  });
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return "";
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

function invoicePricingHref(items: { productId: string | null }[]) {
  const ids = [...new Set(items.map(item => item.productId).filter((id): id is string => Boolean(id && id.length <= 120)))];
  if (!ids.length || ids.length > 100) return null;
  const params = new URLSearchParams({ mode: "margin" });
  ids.forEach(id => params.append("ids", id));
  return "/products/pricing?" + params.toString();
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
  const reviewFilters = params.duplicateReview === "1" ? purchaseReviewFilters(params.reviewFrom, params.reviewTo) : null;
  const historySupplier = typeof params.historySupplier === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(params.historySupplier) ? params.historySupplier : "";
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
  const q = first(params.q).trim().slice(0, 100);
  const from = validDate(first(params.from));
  const to = validDate(first(params.to));
  const invalidRange = Boolean(from && to && from > to);
  const dateRange = !invalidRange && (from || to) ? {
    ...(from ? { gte: new Date(from + "T00:00:00.000Z") } : {}),
    ...(to ? { lt: new Date(new Date(to + "T00:00:00.000Z").getTime() + 86_400_000) } : {}),
  } : null;
  const where: Prisma.PurchaseWhereInput = {
    storeId: user.storeId,
    // Legacy malformed foreign-supplier links must not disclose another tenant
    // through either the regular history or a forged supplier review URL.
    supplier: { storeId: user.storeId },
    ...(historySupplier ? { supplierId: historySupplier } : {}),
    AND: [
      ...(q ? [{ OR: [
        { invoiceNumber: { contains: q, mode: "insensitive" as const } },
        { supplier: { name: { contains: q, mode: "insensitive" as const } } },
        { items: { some: { productName: { contains: q, mode: "insensitive" as const } } } },
      ] }] : []),
      ...(dateRange ? historySupplier ? [{ invoiceDate: dateRange }] : [{ OR: [
        { invoiceDate: dateRange },
        { invoiceDate: null, createdAt: dateRange },
      ] }] : []),
    ],
  };
  const filterActive = Boolean(q || from || to || historySupplier);
  function historyHref(nextPage: number, clear = false) {
    const query = new URLSearchParams();
    if (order) query.set("order", order.id);
    if (!clear) {
      if (q) query.set("q", q);
      if (historySupplier) query.set("historySupplier", historySupplier);
      if (from) query.set("from", from);
      if (to) query.set("to", to);
      if (nextPage > 1) query.set("page", String(nextPage));
    }
    return `/purchases${query.size ? "?" + query.toString() : ""}#purchase-history`;
  }
  const createdId = first(params.created);
  const [suppliers, count, createdPurchase, review] = await Promise.all([
    prisma.supplier.findMany({
      where: { storeId: user.storeId, active: true, id: order?.supplierId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.purchase.count({ where }),
    createdId && createdId.length <= 200 ? prisma.purchase.findFirst({
      where: { id: createdId, storeId: user.storeId, userId: user.id },
      select: { id: true, idempotencyKey: true, items: { select: { productId: true }, take: 101 }, procurementReceipt: { select: { orderId: true } } },
    }) : null,
    reviewFilters?.valid ? loadDuplicatePurchaseReview(user.storeId, reviewFilters.from, reviewFilters.to) : null,
  ]);
  const pageCount = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Number.isFinite(requestedPage) ? Math.min(pageCount, Math.max(1, requestedPage)) : 1;
  const purchases = await prisma.purchase.findMany({
    where,
    include: {
      supplier: { select: { name: true } },
      user: { select: { name: true } },
      procurementReceipt: { select: { purchaseId: true } },
      items: {
        orderBy: { id: "asc" },
        select: {
          id: true, productId: true, productName: true, unit: true, quantity: true, unitCost: true,
          lineTotal: true, netAmount: true, vatRate: true, vatAmount: true, discountAmount: true,
          priceIncludesVat: true, packageName: true, packageQuantity: true,
          packageUnitCost: true, packageFactor: true,
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const errorMessages: Record<string, string> = {
    existingInvoice: "Aynı tedarikçi, fatura numarası ve fatura tarihiyle kayıt zaten var. Yeni stok veya ödeme hareketi oluşturulmadı. Alış geçmişinden mevcut faturayı kontrol edin.",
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
          <a href="#new-purchase" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-3 text-white hover:bg-emerald-800"><Plus size={16} aria-hidden="true" /> Yeni fatura</a>
          <a href="#purchase-history" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Fatura geçmişi</a>
          {reviewFilters ? <a href="#duplicate-review" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Mükerrer fatura incelemesi</a> : <Link prefetch={false} href="/purchases?duplicateReview=1#duplicate-review" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Mükerrer fatura incelemesi</Link>}
          <Link href="/purchases/orders" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Siparişler</Link>
          <Link href="/suppliers" className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 hover:bg-muted">Tedarikçi hesapları</Link>
        </nav>
      </header>

      {params.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {errorMessages[first(params.error)] || "İşlem tamamlanamadı."}
          {first(params.error) === "existingInvoice" && <a className="ml-2 font-semibold underline" href="#purchase-history">Alış geçmişine git</a>}
        </p>
      )}
      {createdPurchase && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
          <p role="status">Alış faturası kaydedildi. Stok ve tedarikçi bakiyesi güncellendi.</p>
          {invoicePricingHref(createdPurchase.items) && <Link className="inline-flex min-h-11 items-center rounded-lg border border-emerald-700 px-3 font-semibold" href={invoicePricingHref(createdPurchase.items)!}>Bu ürünlerin satış fiyatlarını gözden geçir →</Link>}
        </div>
      )}
      <section id="new-purchase" aria-labelledby="new-purchase-heading" className="scroll-mt-24 space-y-3">
        <h2 id="new-purchase-heading" className="text-lg font-semibold">Yeni alış faturası</h2>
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

      </section>

      {reviewFilters && <DuplicateReview from={reviewFilters.from} to={reviewFilters.to} review={review} />}

      <section id="purchase-history" aria-labelledby="purchase-history-heading" className="scroll-mt-24 space-y-4 rounded-2xl border border-border bg-card p-3 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="purchase-history-heading" className="text-lg font-semibold">Son alış faturaları <span className="font-normal text-muted-foreground">({count})</span></h2>
            <p className="mt-1 text-sm text-muted-foreground">Ürünleri ve ödeme ayrıntılarını görmek için bir faturayı açın.</p>
          </div>
          <a href="#new-purchase" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted"><Plus size={16} aria-hidden="true" /> Yeni fatura</a>
        </div>
        <form action="/purchases#purchase-history" method="get" aria-label="Fatura geçmişini filtrele" className="grid gap-3 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,150px)_minmax(0,150px)_auto] lg:items-end">
          {order && <input type="hidden" name="order" value={order.id} />}
          {historySupplier && <input type="hidden" name="historySupplier" value={historySupplier} />}
          <label className="min-w-0 text-sm font-medium sm:col-span-2 lg:col-span-1">
            Fatura, tedarikçi veya ürün
            <input type="search" name="q" maxLength={100} defaultValue={q} placeholder="Örn. süt, fatura no, tedarikçi" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-3" />
          </label>
          <label className="min-w-0 text-sm font-medium">Başlangıç tarihi<input type="date" name="from" defaultValue={from} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2" /></label>
          <label className="min-w-0 text-sm font-medium">Bitiş tarihi<input type="date" name="to" defaultValue={to} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-background px-2" /></label>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-1">
            <button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800"><Search size={16} aria-hidden="true" /> Ara</button>
            {filterActive && <Link href={historyHref(1, true)} className="inline-flex min-h-11 items-center px-2 text-sm font-medium underline">Temizle</Link>}
          </div>
          {invalidRange && <p role="alert" className="text-sm text-red-700 sm:col-span-2 lg:col-span-4">Başlangıç tarihi bitiş tarihinden sonra olamaz. Tarih filtresi uygulanmadı.</p>}
        </form>
        {historySupplier && <p className="rounded-lg border border-border p-2 text-sm text-muted-foreground">Tedarikçi ve belge tarihi filtresi etkin{purchases.length > 0 ? ": " + purchases[0].supplier.name : ""}. Diğer tedarikçileri görmek için filtreyi temizleyin.</p>}
        <p className="text-xs text-muted-foreground">Ödeme durumu fatura kaydedildiği andaki bilgidir; sonradan yapılan ödemeler için <Link href="/suppliers" className="font-medium underline">tedarikçi hesaplarına</Link> bakın.</p>
        {purchases.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {filterActive ? "Aramaya uygun alış faturası bulunamadı." : "Henüz alış faturası yok."}
            {filterActive && <p className="mt-2"><Link className="font-medium underline" href={historyHref(1, true)}>Tüm faturaları göster</Link></p>}
          </div>
        ) : (
          <div className="space-y-2" aria-label="Alış faturaları listesi">
            {purchases.map((purchase) => {
              const pricingHref = invoicePricingHref(purchase.items);
              const fullyPaid = purchase.paidAmount.gte(purchase.total);
              const status = fullyPaid ? "Tam ödendi" : purchase.paidAmount.eq(0) ? "Vadeli" : "Kısmi ödeme";
              return (
                <details key={purchase.id} className="group min-w-0 rounded-xl border border-border bg-background transition-colors hover:border-emerald-500/60 open:border-emerald-600/70">
                  <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl p-3 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-emerald-600 group-open:bg-muted/40 sm:p-4 [&::-webkit-details-marker]:hidden">
                    <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,auto)] sm:items-center sm:gap-5">
                      <div className="min-w-0">
                        <p className="font-semibold">{purchase.supplier.name}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{purchase.invoiceNumber ? `Fatura: ${purchase.invoiceNumber}` : "Fatura numarası yok"} · {invoiceDateLabel(purchase.invoiceDate ?? purchase.createdAt)} · {purchase.items.length} kalem{historySupplier && (purchase.procurementReceipt ? " · Sipariş teslimi" : " · Bağımsız alış")}</p>
                      </div>
                      <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-medium ${fullyPaid ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{status}</span>
                      <p className="font-semibold tabular-nums sm:text-right">{money(purchase.total)}</p>
                    </div>
                    <ChevronDown size={20} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="space-y-4 border-t border-border p-3 sm:p-4">
                    <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/30 p-3 text-sm sm:grid-cols-4">
                      <div><dt className="text-xs text-muted-foreground">Fatura tarihi</dt><dd className="mt-1 font-medium">{invoiceDateLabel(purchase.invoiceDate)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Vade tarihi</dt><dd className="mt-1 font-medium">{invoiceDateLabel(purchase.dueDate)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Kayıt tarihi</dt><dd className="mt-1 font-medium">{invoiceDateLabel(purchase.createdAt)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Kaydeden</dt><dd className="mt-1 font-medium">{purchase.user.name}</dd></div>
                    </dl>
                    <div>
                      <h3 className="mb-2 text-sm font-semibold">Alınan ürünler ({purchase.items.length})</h3>
                      {purchase.items.length === 0 ? <p className="text-sm text-muted-foreground">Bu faturada kayıtlı ürün kalemi yok.</p> :
                        <ul className="divide-y divide-border rounded-lg border border-border">
                          {purchase.items.map(item => (
                            <li key={item.id} className="space-y-2 p-3">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p className="min-w-0 font-medium">{item.productName}</p>
                                <p className="font-semibold tabular-nums">{money(item.lineTotal)}</p>
                              </div>
                              <dl className="grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6">
                                <div><dt className="text-muted-foreground">Miktar</dt><dd className="mt-1 font-medium">{formatQty(item.quantity, item.unit)}</dd></div>
                                <div><dt className="text-muted-foreground">Birim alış fiyatı</dt><dd className="mt-1 font-medium">{amount(item.unitCost, 6)}</dd></div>
                                <div><dt className="text-muted-foreground">Fiyat türü</dt><dd className="mt-1">{item.priceIncludesVat === null ? "—" : item.priceIncludesVat ? "KDV dahil" : "KDV hariç"}</dd></div>
                                <div><dt className="text-muted-foreground">Net bedel</dt><dd className="mt-1">{amount(item.netAmount)}</dd></div>
                                <div><dt className="text-muted-foreground">KDV{item.vatRate !== null ? ` (%${formatQty(item.vatRate)})` : ""}</dt><dd className="mt-1">{amount(item.vatAmount)}</dd></div>
                                <div><dt className="text-muted-foreground">İskonto</dt><dd className="mt-1">{amount(item.discountAmount)}</dd></div>
                              </dl>
                              {item.packageName && <p className="text-xs text-muted-foreground">
                                Ambalaj: {item.packageName}{item.packageQuantity !== null ? ` · ${formatQty(item.packageQuantity)} ambalaj` : ""}{item.packageFactor !== null ? ` · ambalaj başına ${formatQty(item.packageFactor, item.unit)}` : ""}{item.packageUnitCost !== null ? ` · ${amount(item.packageUnitCost)} / ambalaj` : ""}
                              </p>}
                            </li>
                          ))}
                        </ul>}
                    </div>
                    <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border p-3 text-sm tabular-nums sm:grid-cols-3">
                      <div><dt className="text-xs text-muted-foreground">Net bedel</dt><dd className="mt-1 font-medium">{amount(purchase.netAmount)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">KDV</dt><dd className="mt-1 font-medium">{amount(purchase.vatAmount)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">İskonto</dt><dd className="mt-1 font-medium">{amount(purchase.discountAmount)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">İlk ödeme</dt><dd className="mt-1 font-medium">{money(purchase.paidAmount)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">İlk kalan borç</dt><dd className="mt-1 font-medium">{money(purchase.total.minus(purchase.paidAmount))}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Fatura toplamı</dt><dd className="mt-1 text-base font-semibold">{money(purchase.total)}</dd></div>
                    </dl>
                    {pricingHref && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 p-3">
                      <p className="text-sm text-muted-foreground">Bu faturadaki ürünlerin güncel maliyetine göre satış fiyatlarını kontrol edin. Onay vermeden fiyatlar değişmez.</p>
                      <Link className="inline-flex min-h-11 items-center rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted" href={pricingHref}>Fiyat ve marj önizlemesi</Link>
                    </div>}
                    {purchase.netAmount === null && <p className="text-xs text-amber-700">Eski kayıt · KDV ayrıntısı yok. Eksik değerler “—” olarak gösterilir.</p>}
                  </div>
                </details>
              );
            })}
          </div>
        )}
        <nav aria-label="Fatura geçmişi sayfaları" className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
          {page <= 1 ? <span aria-disabled="true" className="px-2 text-muted-foreground">Önceki</span> : <Link className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 font-medium hover:bg-muted" href={historyHref(page - 1)}>Önceki</Link>}
          <span className="text-center text-xs text-muted-foreground">{count ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, count)} / ${count} · ` : ""}Sayfa {page} / {pageCount}</span>
          {page >= pageCount ? <span aria-disabled="true" className="px-2 text-muted-foreground">Sonraki</span> : <Link className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 font-medium hover:bg-muted" href={historyHref(page + 1)}>Sonraki</Link>}
        </nav>
      </section>
    </main>
  );
}
