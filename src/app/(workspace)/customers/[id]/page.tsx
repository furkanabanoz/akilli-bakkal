import ProductCreditPreview from "./product-credit-preview";
import { reverseCustomerProductCredit } from "../product-credit-reversal-actions";
import { enableCustomerProductCredit } from "../product-credit-activation-actions";
import { isProductCreditActivationEnabled } from "@/lib/product-credit/activation";
import Link from "next/link";
import { Prisma } from "@/generated/prisma/client";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requireWorkspaceRole } from "@/lib/auth-guard";
import RecoverablePaymentForm from "@/components/recoverable-payment-form";
import { paymentStorageKey, type TillBoundPaymentScope } from "@/lib/payment-recovery";
import { prisma } from "@/lib/prisma";
import { CampaignForm as HydratedForm } from "../../products/campaigns/campaign-form";
import { archiveCustomer, restoreCustomer, recordCustomerPayment, updateCustomer, saveCreditTerms } from "../actions";
import PaymentReminder from "./payment-reminder";
import { ageCustomerDebt } from "@/lib/customer-credit";
import { formatQty } from "@/lib/product-labels";
import { paymentMethodLabel } from "@/lib/payment-labels";
import { loadStatementItems } from "./statement-detail";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    created?: string;
    updated?: string;
    archived?: string;
    restored?: string;
    payment?: string;
    reversed?: string;
    productCreditActivated?: string;
    error?: string;
  }>;
};

function money(value: unknown) {
  return Number(value).toLocaleString("tr-TR", {
    style: "currency",
    currency: "TRY",
  });
}

export default async function CustomerAccountPage({
  params,
  searchParams,
}: Props) {
  const user = await requireWorkspaceRole(["OWNER", "MANAGER"], "/customers");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const [customer, ledgerTotals, purchaseSummary, lastPaymentSummary, activePaymentTill] = await Promise.all([
    prisma.customer.findFirst({
      where: { id, storeId: user.storeId },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        active: true,
        balance: true,
        productCreditEnabled: true,
        creditLimit: true,
        creditPolicy: true,
        paymentTermDays: true,
        creditNote: true,
        customerGroup: true,
        ledgerEntries: {
          where: { storeId: user.storeId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
          select: {
            id: true,
            type: true,
            saleId: true,
            saleReturnId: true,
            amount: true,
            balanceAfter: true,
            method: true,
            note: true,
            productCreditReversalOfId: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        },
      },
    }),
    prisma.customerLedgerEntry.groupBy({
      by: ["type"],
      where: { customerId: id, storeId: user.storeId },
      _sum: { amount: true },
      _max: { createdAt: true },
    }),
    prisma.sale.aggregate({
      where: { customerId: id, storeId: user.storeId, status: { not: "VOIDED" } },
      _sum: { total: true },
      _max: { createdAt: true },
    }),
    prisma.customerLedgerEntry.aggregate({ where: { storeId: user.storeId, customerId: id, type: "PAYMENT", amount: { lt: 0 } }, _max: { createdAt: true } }),
    prisma.cashSession.findFirst({ where: { storeId: user.storeId, closedAt: null }, select: { id: true } }),
  ]);
  if (!customer) notFound();
  // The financial journal retains TL values, but quantity-denominated debts
  // exist only for customers explicitly activated for the new mode.
  const storeAccounting = await prisma.store.findFirst({
    where: { id: user.storeId }, select: { accountingStatus: true },
  });
  const itemsFor = await loadStatementItems(prisma, { storeId: user.storeId, customerId: id }, customer.ledgerEntries);
  const dateInput = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
  const now = new Date();
  const statementFrom = dateInput.format(new Date(now.getTime() - 29 * 86_400_000));
  const statementTo = dateInput.format(now);
  const activationAvailable = isProductCreditActivationEnabled();
  const accountingReady = storeAccounting?.accountingStatus === "ACTIVE";
  const productCreditLines = await prisma.productCreditLine.findMany({
    where: { storeId: user.storeId, customerId: id, remainingQuantity: { gt: 0 }, saleItem: { sale: { storeId: user.storeId, customerId: id }, product: { storeId: user.storeId } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 10001,
    select: { id: true, remainingQuantity: true, createdAt: true, saleItem: { select: { productName: true, unit: true, product: { select: { salePrice: true, active: true, unit: true } } } } },
  });
  const completeProductList = productCreditLines.length <= 10000;
  const validProductPrices = completeProductList && productCreditLines.every(l => l.saleItem.product.active && l.saleItem.product.unit === l.saleItem.unit && l.saleItem.product.salePrice.gt(0));
  const productQuote = validProductPrices ? productCreditLines.reduce((sum, l) => sum.plus(l.remainingQuantity.mul(l.saleItem.product.salePrice).toDecimalPlaces(2)), new Prisma.Decimal(0)) : null;

  const phone = customer.phone?.replace(/[\s()-]/g, "") ?? "";
  const whatsappPhone = /^\+[1-9]\d{7,14}$/.test(phone) ? phone.slice(1)
    : /^0?5\d{9}$/.test(phone) ? `90${phone.slice(-10)}` : null;
  const lastPayment = lastPaymentSummary._max.createdAt;
  const reversibleCashSettlements = user.role === "OWNER" && customer.active ? await prisma.productCreditSettlement.findMany({
    where: { storeId: user.storeId, customerId: id, method: "CASH", adjustmentDocumentReference: null, reversalLedgerEntries: { none: {} } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
    select: { id: true, createdAt: true, originalAmount: true, collectedAmount: true, lines: { select: { originalAmount: true, collectedAmount: true } } },
  }) : [];
  const businessDate = (date: Date | null | undefined) => date?.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" }) ?? "—";
  const ageing = await prisma.$transaction(async tx => {
    const account = await tx.customer.findFirst({ where: { id, storeId: user.storeId }, select: { balance: true } });
    const entries = await tx.customerLedgerEntry.findMany({
      where: { customerId: id, storeId: user.storeId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { amount: true, saleId: true, type: true, dueOn: true, productCreditReversalOfId: true },
      take: 10001,
    });
    return account && entries.length <= 10000
      ? ageCustomerDebt(entries.map(entry => ({ ...entry, amount: entry.amount.toString() })), account.balance.toString(), new Date()) : null;
  }, { isolationLevel: "RepeatableRead" });
  const totalCredit = Number(
    ledgerTotals.find((entry) => entry.type === "CREDIT_SALE")?._sum.amount ?? 0,
  );
  const totalPayments = Math.abs(
    Number(ledgerTotals.find((entry) => entry.type === "PAYMENT")?._sum.amount ?? 0),
  );
  const totalReturns = Math.abs(
    Number(ledgerTotals.find((entry) => entry.type === "SALE_RETURN")?._sum.amount ?? 0),
  );

  const notice = query.productCreditActivated ? "Ürün veresiye hesabı etkinleştirildi. Fiyat farkı tahsilatı kapalıdır." : query.reversed ? "Nakit ürün tahsilatı terslendi; cari borç ve ürün miktarı geri açıldı." : query.created
    ? "Müşteri oluşturuldu."
    : query.updated
      ? "Müşteri bilgileri güncellendi."
      : query.restored && customer.active
        ? "Müşteri yeniden aktifleştirildi; hesap geçmişi korundu."
        : query.archived && !customer.active
        ? "Müşteri arşivlendi; hesap geçmişi korundu."
        : "";

  const paymentScope: TillBoundPaymentScope = {
    cashSessionId: activePaymentTill?.id ?? null,
    storeId: user.storeId, userId: user.id, targetId: customer.id, operation: "CUSTOMER_PAYMENT",
  };

  return (
    <main data-ui-page="business" className="mx-auto min-h-screen max-w-5xl min-w-0 space-y-4 bg-background px-3 py-5 text-foreground [overflow-wrap:anywhere] [&_input]:min-w-0 [&_select]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full sm:px-6 lg:px-8">
      <header className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(14rem,1fr)] sm:items-stretch sm:p-5">
        <div className="min-w-0">
          <Link href={customer.active ? "/customers" : "/customers?tab=archived"} className="inline-flex min-h-9 items-center text-sm font-medium text-emerald-700 hover:underline">
            {customer.active ? "← Müşteri listesi" : "← Arşivlenen müşteriler"}
          </Link>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{customer.name}</h1>
          <p className="mt-1 text-sm text-gray-600">
            {customer.phone && <a className="inline-block py-1 underline underline-offset-4" href={`tel:${customer.phone}`}>{customer.phone}</a>}
            {customer.phone && customer.email && " · "}
            {customer.email && <a className="inline-block py-1 underline underline-offset-4" href={`mailto:${customer.email}`}>{customer.email}</a>}
            {!customer.phone && !customer.email && "İletişim bilgisi eklenmedi"}
            {!customer.active && " · Arşivlendi"}
          </p>
        </div>
        <section aria-label="Cari bakiye" className="rounded-xl bg-[#10382e] p-4 text-[#effbf4] sm:p-5">
          <p className="text-sm font-medium text-[#c2e0d0]">{customer.balance.lt(0) ? "Müşteri alacağı (TL)" : customer.balance.gt(0) ? "Muhasebe borcu (TL)" : "Muhasebe bakiyesi yok"}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
            {money(customer.balance.abs())}
          </p>
        </section>
      </header>
      {!customer.active && (
        <section aria-label="Arşivlenen müşteri" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/50 p-4">
          <div className="min-w-0">
            <h2 className="font-semibold">Müşteri arşivde</h2>
            <p className="mt-1 text-sm text-muted-foreground">Ekstre ve bakiye korunur. Yeni satışlarda kullanmak için müşteriyi yeniden aktifleştirin.</p>
          </div>
          <HydratedForm action={restoreCustomer} className="w-full sm:w-auto">
            <input type="hidden" name="customerId" value={customer.id} />
            <button type="submit" className="min-h-11 w-full rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 sm:w-auto">
              Müşteriyi yeniden aktifleştir
            </button>
          </HydratedForm>
        </section>
      )}
      <nav aria-label="Cari hesap işlemleri" className="flex flex-wrap gap-2 text-sm font-semibold">
        {customer.balance.gt(0) && <a href="#odeme" className="rounded-lg bg-emerald-700 px-4 py-2.5 text-white hover:bg-emerald-800">Tahsilat yap</a>}
        <a href="#bilgiler" className="rounded-lg border px-3 py-2.5 hover:underline">Bilgileri düzenle</a>
        <a href="#ekstre" className="rounded-lg border px-4 py-2.5 hover:underline">Hesap ekstresi</a>
        
      </nav>
      {customer.active && <details className="rounded-xl border p-4">
        <summary className="cursor-pointer font-semibold">Veresiye ayarları</summary>
        <form action={saveCreditTerms.bind(null, customer.id)} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label>Limit (TL) <input name="creditLimit" inputMode="decimal" defaultValue={customer.creditLimit?.toString()} placeholder="Limitsiz" className="mt-1 block min-h-10 w-full rounded-lg border px-2" /></label>
          <label>Varsayılan vade (gün) <input name="paymentTermDays" type="number" min={0} max={365} defaultValue={customer.paymentTermDays ?? ""} className="mt-1 block min-h-10 w-full rounded-lg border px-2" /></label>
          <label>Limit aşımı <select name="creditPolicy" defaultValue={customer.creditPolicy} className="mt-1 block min-h-10 w-full rounded-lg border px-2">
            <option value="BLOCK">Engelle</option><option value="APPROVAL">Yetkili onayı</option><option value="WARN">Uyar</option>
          </select></label>
          <label>Müşteri grubu <input name="customerGroup" maxLength={80} defaultValue={customer.customerGroup ?? ""} className="mt-1 block min-h-10 w-full rounded-lg border px-2" /></label>
          <label>Not <textarea name="creditNote" maxLength={500} defaultValue={customer.creditNote ?? ""} className="mt-1 block min-h-10 w-full rounded-lg border px-2" /></label>
          <button type="submit" className="min-h-10 rounded-lg border px-3 py-2">Veresiye ayarlarını kaydet</button>
        </form>
      </details>}
      {query.error === "creditTerms" && <p role="alert">Veresiye limiti, vade veya politika geçersiz.</p>}
      {!customer.productCreditEnabled && (
        <section aria-label="Veresiye takip türü" className="rounded-xl border p-4">
          <h2 className="font-semibold">Bu müşteri TL bazlı eski veresiye sisteminde</h2>
          <p className="mt-2 text-sm">Yukarıdaki TL tutarı ürün-adet borcu değildir. Eski satışların ürün miktarları, sonradan yapılan tahsilatlar ve iadelerle güvenilir biçimde eşleştirilmeden kalan ürün adedi hesaplanamaz. Geçmiş borç otomatik dönüştürülmez.</p>
          <p className="mt-2 text-sm">Yeni ürün-adet veresiye işlemleri için işletme sahibi tarafından ayrı hesap etkinleştirmesi gerekir.</p>
          {!accountingReady && <div className="mt-2 text-sm" role="status">Mağaza muhasebesi henüz ACTIVE değil; ürün veresiye hesabı bu durumda açılamaz. Önce muhasebe açılış ve mutabakat işlemleri tamamlanmalı. {user.role === "OWNER" && <Link href="/accounting" className="font-semibold underline underline-offset-2">Muhasebe açılışını incele</Link>}</div>}
          {!activationAvailable && <p className="mt-2 text-sm" role="status">Ürün veresiye etkinleştirmesi bu yayında kapalı. Sunucuda PRODUCT_CREDIT_ACTIVATION_ENABLED=0 kapatma ayarı etkin. Tekrar açmak için bu ayarı kaldırın.</p>}
          {!customer.balance.isZero() && <p className="mt-2 text-sm" role="status">Bu müşterinin mevcut TL bakiyesi sıfır değil. Borcu silmeden veya gerçek ürün eşlemesini doğrulamadan yeni takip türüne geçişe izin verilmez.</p>}
        </section>
      )}
      {customer.productCreditEnabled ? <section className="rounded-xl border p-4">
        <h2 className="font-semibold">Ürün veresiye etkin</h2>
        <p className="mt-1 text-sm text-muted-foreground">Fiyat farkı içeren tahsilatlar kapalıdır.</p>
      </section> : user.role === "OWNER" && customer.active && activationAvailable && accountingReady ? (
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer font-semibold">Ürün veresiye hesabını etkinleştir</summary>
          {customer.balance.isZero() && productCreditLines.length === 0 ? (
            <form action={enableCustomerProductCredit} className="mt-3 space-y-3">
              <input type="hidden" name="customerId" value={customer.id} />
              <p className="text-sm">Yeni veresiye satışları ürün ve miktar bazında takip edilir. Fiyat farkı tahsilatı kapalı kalır. Geçmiş kayıtlar dönüştürülmez.</p>
              <label className="block text-sm">Anlaşma referansı
                <input name="agreementReference" required maxLength={128} className="mt-1 block w-full rounded border p-2" />
              </label>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="agreementConfirmed" required /> Müşteriyle belgelenmiş ürün veresiye anlaşması bulunduğunu onaylıyorum.</label>
              <button type="submit" className="rounded border px-3 py-2">Ürün veresiye hesabını aç</button>
            </form>
          ) : <p className="mt-2 text-sm">Mevcut cari bakiye veya açık ürün borcu sıfırlanmadan hesap etkinleştirilemez.</p>}
        </details>
      ) : null}
      {productCreditLines.length > 0 && <section className="rounded-xl border p-4">
        <h2 className="font-semibold">Ürün-adet bazlı açık veresiye borcu</h2>
        {!completeProductList && <p role="alert">Ürün listesi sınırı aşıldı. Tahsilat hesaplanamaz.</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr><th>Ürün</th><th>Kalan miktar</th><th>Birim</th><th>Veriliş tarihi</th></tr></thead>
            <tbody>{productCreditLines.slice(0, 10000).map(l => <tr key={l.id} className="border-t">
              <td className="py-2">{l.saleItem.productName}</td><td>{l.remainingQuantity.toString()}</td><td>{l.saleItem.unit}</td><td>{businessDate(l.createdAt)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <details className="mt-4 rounded-lg border p-3">
          <summary className="cursor-pointer font-semibold">Güncel fiyatlarla borcu hesapla</summary>
          {productQuote !== null ? <><p className="mt-2 text-xl font-bold">{money(productQuote)}</p><p className="text-sm">Ürün seçimiyle tahsilat tutarını doğrulayın. Fiyat farkı olan işlemler belge ve muhasebe onayı olmadan kapatılamaz.</p></> : <p role="alert">Güncel fiyat veya ürün birimi doğrulanamadı.</p>}
          {completeProductList && productCreditLines.length <= 1000 && <ProductCreditPreview customerId={customer.id} lines={productCreditLines.map(l => ({ id: l.id, name: l.saleItem.productName, quantity: l.remainingQuantity.toString(), unit: l.saleItem.unit }))} />}
        </details>
      </section>}
      {reversibleCashSettlements.some(settlement => settlement.originalAmount.eq(settlement.collectedAmount) && settlement.lines.length > 0 && settlement.lines.every(line => line.originalAmount.eq(line.collectedAmount))) && (
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer font-semibold">Nakit ürün tahsilatı tersleme</summary>
          <p className="mt-2 text-sm">Yalnızca fiyat farkı olmayan nakit tahsilatlar. Onaylanan kayıt borcu yeniden açar. Başarılı kayıtla birlikte nakit iadeyi gerçekleştirin; kart iadeleri desteklenmez.</p>
          {reversibleCashSettlements.filter(settlement => settlement.originalAmount.eq(settlement.collectedAmount) && settlement.lines.length > 0 && settlement.lines.every(line => line.originalAmount.eq(line.collectedAmount))).map(settlement => (
            <form key={settlement.id} action={reverseCustomerProductCredit} className="mt-3 space-y-2 rounded-lg border p-3">
              <input type="hidden" name="customerId" value={customer.id} />
              <input type="hidden" name="settlementId" value={settlement.id} />
              <input type="hidden" name="idempotencyKey" value={randomUUID()} />
              <p>{businessDate(settlement.createdAt)} · <strong>{money(settlement.collectedAmount)}</strong></p>
              <label className="block text-sm">Tersleme açıklaması<input name="reason" minLength={3} maxLength={200} required className="mt-1 block w-full rounded border p-2" /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="refundConfirmed" required /> Nakit iadesi ve borcun yeniden açılmasını onaylıyorum.</label>
              <button type="submit" className="rounded border border-red-300 px-3 py-2 text-sm text-red-700">Tahsilatı tersle</button>
            </form>
          ))}
        </details>
      )}
      <section className="rounded-xl border p-4">
        <h2 className="font-semibold">Borç yaşlandırması</h2>
        {ageing ? <dl className="mt-2 grid grid-cols-2 gap-3 text-sm tabular-nums sm:grid-cols-3 [&_dt]:text-xs [&_dt]:text-muted-foreground">
          {["Vadesi gelmemiş", "1–30 gün", "31–60 gün", "61–90 gün", "90 günden fazla", "Vadesi bilinmiyor"].map((label, index) => (
            <div key={label}><dt>{label}</dt><dd className="font-semibold">{money(ageing[index])}</dd></div>
          ))}
        </dl> : <p className="text-sm">Hareket sayısı yaşlandırma sınırını aşıyor; ekstreyi kullanın.</p>}
        <p className="mt-2 text-sm">İadeler bağlı satışa, tahsilatlar en eski açık borca mahsup edilir. Eski kayıtlara vade atanmaz.</p>
      </section>
      <dl className="grid grid-cols-2 gap-3 rounded-xl border p-4 text-sm sm:grid-cols-3 max-sm:[&>div:last-child]:col-span-2">
        <div><dt>Son kayıtlı alışveriş</dt><dd className="font-semibold">{businessDate(purchaseSummary._max.createdAt)}</dd></div>
        <div><dt>Son tahsilat</dt><dd className="font-semibold">{businessDate(lastPayment)}</dd></div>
        <div><dt>Kayıtlı alışveriş toplamı (iadeler düşülmeden)</dt><dd className="font-semibold">{money(purchaseSummary._sum.total ?? 0)}</dd></div>
      </dl>
      {customer.active && customer.balance.gt(0) && whatsappPhone && (
        <PaymentReminder phone={whatsappPhone} initialMessage={`Merhaba ${customer.name}, açık hesap bakiyeniz ${money(customer.balance)}. Ödeme hakkında bizimle iletişime geçebilirsiniz.`} />
      )}

      <section aria-label="Cari hareket toplamları" className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
        <article className="bg-card p-4">
          <p className="text-sm text-gray-500">Toplam veresiye satış</p>
          <p className="mt-2 text-xl font-bold tabular-nums">{money(totalCredit)}</p>
        </article>
        <article className="bg-card p-4">
          <p className="text-sm text-gray-500">Toplam tahsilat (net)</p>
          <p className="mt-2 text-xl font-bold tabular-nums text-emerald-700">{money(totalPayments)}</p>
        </article>
        <article className="bg-card p-4">
          <p className="text-sm text-gray-500">İade / iptal düzeltmesi</p>
          <p className="mt-2 text-xl font-bold tabular-nums">{money(totalReturns)}</p>
        </article>
      </section>

      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {query.error && query.error !== "creditTerms" && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
          {query.error === "balance"
            ? "Tahsilat borç bakiyesini aşamaz."
            : query.error === "productCreditArchive"
              ? "Açık ürün veresiye borcu olan müşteri arşivlenemez. Önce borcu kapatın."
              : query.error === "productCreditActivationDisabled" ? "Ürün veresiye etkinleştirme henüz yayına açılmadı."
              : query.error === "productCreditActivationAgreement" ? "Anlaşma referansı ve onayı zorunludur."
              : query.error === "productCreditActivationBalance" ? "Mevcut açık bakiye varken ürün veresiye etkinleştirilemez."
              : query.error === "productCreditActivationAccounting" ? "Etkin muhasebe gereklidir."
              : query.error === "productCreditActivation" ? "Ürün veresiye hesabı etkinleştirilemedi."
              : query.error === "productCreditAlreadyReversed" ? "Bu tahsilat zaten terslendi."
              : query.error === "productCreditReversalUnsupported" ? "Kart veya fiyat farkı içeren tahsilatlar bu işlemle terslenemez."
              : query.error === "productCreditReversalCash" ? "Açık ve yeterli mutabık kasa bakiyesi gerekir."
              : query.error === "productCreditReversalPeriod" ? "Kapalı muhasebe dönemindeki tahsilat terslenemez."
              : query.error === "productCreditReversal" ? "Tersleme yapılamadı. Tahsilat geçmişini ve mutabakatı kontrol edin."
              : "Bilgileri kontrol edin veya işlemi tekrar deneyin."}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-3 py-3">
          <h2 tabIndex={-1} id="ekstre" className="scroll-mt-24 font-semibold text-gray-900">Hesap ekstresi</h2>
          <form action={`/customers/${customer.id}/statement`} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
            <label>Başlangıç <input name="from" type="date" min="2017-01-01" defaultValue={statementFrom} required className="mt-1 block min-h-10 w-full rounded-lg border px-2" /></label>
            <label>Bitiş <input name="to" type="date" min="2017-01-01" defaultValue={statementTo} required className="mt-1 block min-h-10 w-full rounded-lg border px-2" /></label>
            <label>Ekstre içeriği
              <select name="detail" defaultValue="summary" className="mt-1 block min-h-10 w-full rounded-lg border px-2">
                <option value="summary">Özet (ürünsüz)</option>
                <option value="products">Ürünler ve miktarlar</option>
                <option value="full">Ürünler ve fiyatları</option>
              </select>
            </label>
            <button type="submit" className="min-h-10 rounded-lg border px-3 py-2">CSV ekstresi indir</button>
            <button type="submit" name="format" value="print" formTarget="_blank" className="min-h-10 rounded-lg border px-3 py-2">Yazdır / PDF</button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">Son {customer.ledgerEntries.length} hareket · En yeni işlem ilk sırada. Daha eski kayıtlar için tarih aralığı seçin.</p>
          <p className="mt-1 text-xs text-muted-foreground">Ürün bilgileri satış ve iade belgelerindeki tarihsel fiyat ve miktarlardır; kalan ürün borcu değildir. Karma ödemelerde belge toplamı cari hareketten farklı olabilir.</p>
          {!itemsFor && <p role="status" className="mt-2 text-sm text-muted-foreground">Ürün detayı sınırı aşıldı. Daha kısa tarih aralığında ürünlü ekstre alın.</p>}
        </div>
        {customer.ledgerEntries.length === 0 ? (
          <p className="p-10 text-center text-sm text-gray-500">Hesap hareketi bulunmuyor.</p>
        ) : (
          <div role="region" aria-label="Hesap ekstresi" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-700">
                <tr>
                  <th scope="col" className="px-3 py-3">Tarih</th>
                  <th scope="col" className="px-3 py-3">İşlem</th>
                  <th scope="col" className="px-3 py-3">Açıklama ve ürünler</th>
                  <th scope="col" className="px-3 py-3 text-right">Tutar</th>
                  <th scope="col" className="px-3 py-3 text-right">Bakiye</th>
                  <th scope="col" className="px-3 py-3">İşlemi yapan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customer.ledgerEntries.map((entry) => {
                  const items = itemsFor?.(entry) ?? [];
                  return <tr key={entry.id}>
                    <td className="px-3 py-3">{entry.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}</td>
                    <td className="px-3 py-3">
                      {entry.type === "OFFSET" ? "Mahsup / sınıflandırma" : entry.type === "OPENING" ? "Devir farkı" : entry.type === "CREDIT_SALE" ? "Veresiye satış" : entry.type === "PAYMENT" ? `${entry.productCreditReversalOfId ? "Tahsilat tersleme" : "Tahsilat"} (${entry.method ? paymentMethodLabel(entry.method) : "—"})` : "İade"}
                    </td>
                    <td className="min-w-[220px] px-3 py-3 text-muted-foreground">
                      {entry.note || "—"}
                      {items.length > 0 && (
                        <details className="mt-2 rounded-lg border p-2 text-foreground">
                          <summary className="cursor-pointer font-medium">{items.length} ürün kalemi</summary>
                          <ul className="mt-2 divide-y divide-border">
                            {items.map(item => (
                              <li key={item.id} className="py-2">
                                <p className="font-medium">{item.productName}</p>
                                <p className="text-xs text-muted-foreground">{formatQty(item.quantity, item.unit)} · {entry.type === "SALE_RETURN" ? "İlk satış birim fiyatı" : "Birim fiyat"} {money(item.unitPrice)}</p>
                                {item.discountAmount?.gt(0) && <p className="text-xs text-muted-foreground">İndirim {money(item.discountAmount)}</p>}
                                <p className="font-semibold tabular-nums">Toplam {money(item.lineTotal)}</p>
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {itemsFor && items.length === 0 && (entry.type === "CREDIT_SALE" || entry.type === "SALE_RETURN") && <p className="mt-1 text-xs">Bağlı ürün belgesi yok.</p>}
                    </td>
                    <td className={`px-3 py-3 text-right tabular-nums ${entry.amount.lessThan(0) ? "text-emerald-700" : "text-gray-900"}`}>
                      {money(entry.amount)}
                    </td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums">{money(entry.balanceAfter)}</td>
                    <td className="px-3 py-3">{entry.user?.name ?? "Sistem"}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 id="bilgiler" tabIndex={-1} className="scroll-mt-24 font-semibold text-gray-900">Müşteri bilgileri</h2>
        <HydratedForm action={updateCustomer} className="mt-4 grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="customerId" value={customer.id} />
          <label className="block min-w-0 text-sm font-medium">
            Ad soyad
            <input name="name" required minLength={2} maxLength={100} defaultValue={customer.name} aria-label="Ad soyad" className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm" />
          </label>
          <label className="block min-w-0 text-sm font-medium">
            Telefon <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
            <input name="phone" type="tel" maxLength={30} defaultValue={customer.phone ?? ""} aria-label="Telefon" className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm" />
          </label>
          <label className="block min-w-0 text-sm font-medium">
            E-posta <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
            <input name="email" type="email" maxLength={254} defaultValue={customer.email ?? ""} aria-label="E-posta" className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm" />
          </label>
          <button className="rounded-lg border px-4 py-2 text-sm font-semibold sm:col-span-3 sm:justify-self-start">
            Bilgileri güncelle
          </button>
        </HydratedForm>
      </section>

      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h2 tabIndex={-1} id="odeme" className="scroll-mt-24 font-semibold text-gray-900">Borç tahsilatı</h2>
          <RecoverablePaymentForm key={paymentStorageKey(paymentScope)} scope={paymentScope} action={recordCustomerPayment} className="mt-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr_auto]">
            {customer.balance.greaterThan(0) && <>
            <label className="col-span-full block text-sm">Satış belgesi kimliği (isteğe bağlı)
              <input name="documentId" maxLength={128} className="mt-1 block w-full max-w-sm rounded-lg border px-3 py-2" />
            </label>
            {query.error === "document" && <p role="alert" className="col-span-full text-sm text-red-700">Belge açık değil veya bu cariye ait değil.</p>}
            <label className="block min-w-0 text-sm font-medium">
              Tahsilat tutarı (₺)
              <input name="amount" inputMode="decimal" type="number" required min="0.01" step="0.01" max={Number(customer.balance)} placeholder="Tutar (₺)" aria-label="Tahsilat tutarı" className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm" />
            </label>
            <label className="block text-sm font-medium">Tahsilat yöntemi
              <select aria-label="Tahsilat yöntemi" name="method" defaultValue="CASH" className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm">
              <option value="CASH">Nakit</option>
              <option value="CARD">Kart</option>
            </select>
            </label>
            <label className="block min-w-0 text-sm font-medium">
              Açıklama <span className="text-xs font-normal text-gray-500">(isteğe bağlı)</span>
              <input name="note" maxLength={300} aria-label="İşlem açıklaması" className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm" />
            </label>
            <button className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white">
              Tahsil et
            </button>
            </>}
          </RecoverablePaymentForm>
        {!customer.balance.greaterThan(0) && <p className="mt-2 text-sm text-gray-600">Tahsil edilecek açık borç bulunmuyor.</p>}
      </section>

      {customer.active && (
        <form action={archiveCustomer} className="flex justify-end">
          <input type="hidden" name="customerId" value={customer.id} />
          <button className="rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">
            Müşteriyi arşivle
          </button>
        </form>
      )}

    </main>
  );
}
