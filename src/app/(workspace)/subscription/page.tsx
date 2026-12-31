import { serviceDeskEnabled } from "@/lib/saas/service-desk";
import OwnerOnboarding from "@/components/saas/owner-onboarding";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Banknote, CalendarDays, CheckCircle2, CircleHelp, Clock3, LockKeyhole, Mail, ReceiptText } from "lucide-react";
import { EntitlementList } from "@/components/saas/entitlement-list";
import { billingHistoryPage, billingIntervalLabel, formatSaasDate, formatSaasMoney, subscriptionStateLabel, supportHref } from "@/lib/saas/customer-presentation";
import { freeAccessEntitlements, loadOwnerSubscription } from "@/lib/saas/customer-portal";

export const metadata: Metadata = {
  title: "Aboneliğim",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ sayfa?: string | string[] }> };
const buttonClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2";

export default async function SubscriptionPage({ searchParams }: Props) {
  const data = await loadOwnerSubscription(billingHistoryPage((await searchParams).sayfa));
  const { subscription, payments, bank, supportEmail } = data;
  const supportLink = supportHref(supportEmail, "Akıllı Bakkal abonelik desteği");
  const renewalLink = supportHref(supportEmail, "Akıllı Bakkal abonelik yenileme veya paket değişikliği");

  return (
    <main data-ui-page="subscription" className="mx-auto min-w-0 max-w-6xl space-y-6 px-4 py-5 tabular-nums [overflow-wrap:anywhere] sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Aboneliğim</h1>
          <p className="mt-1 break-words text-sm text-muted-foreground">{data.storeName} için paket, erişim ve ödeme geçmişi.</p>
        </div>
        {serviceDeskEnabled() && <Link href="/support" className={buttonClass}><CircleHelp size={16}/> Yardım ve duyurular</Link>}
        <Link href="/tanitim#paketler" className={buttonClass}>{data.freeAccess ? "Ücretsiz kullanım" : "Yayınlanan paketler"} <ArrowRight size={16} aria-hidden="true" /></Link>
      </header>

      {data.freeAccess ? (
        <section aria-labelledby="free-access-title" className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="free-owner-access">
          <div className="grid gap-5 bg-[#103f32] p-6 text-white sm:p-8 lg:grid-cols-2 lg:items-center">
            <div><p className="flex items-center gap-2 text-sm text-[#b9dfcd]"><CheckCircle2 size={20} aria-hidden="true" /> Ücretsiz kullanım etkin</p><h2 id="free-access-title" className="mt-3 text-3xl font-semibold">Tam erişim</h2><p className="mt-2 text-4xl font-semibold">₺0</p><p className="mt-3 text-sm leading-6 text-[#d6eadf]">Abonelik ücreti, deneme bitiş tarihi veya paket kotası yok. Kart ve banka bilgisi gerekmez.</p></div>
            <div className="rounded-xl border border-white/20 bg-white/10 p-4 text-sm leading-6">Mevcut hesap ve mağaza yetkileriniz geçerli. Ücretli abonelik kendiliğinden başlamaz.</div>
          </div>
          <div className="p-6 sm:p-8"><h3 className="mb-4 font-semibold">Ücretsiz kullanım kapsamı</h3><EntitlementList items={freeAccessEntitlements()} />{supportLink && <a className={buttonClass + " mt-5"} href={supportLink}><Mail size={17} aria-hidden="true" /> Destek</a>}</div>
        </section>
      ) : !subscription ? (
        <section aria-labelledby="not-enrolled" className="rounded-2xl border border-border bg-card p-6 sm:p-8">
          <div className="mb-4 flex size-12 items-center justify-center rounded-xl bg-muted"><CircleHelp aria-hidden="true" className="text-muted-foreground" /></div>
          <h2 id="not-enrolled" className="text-xl font-semibold">Henüz ticari abonelik tanımlanmamış</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{data.legacyAccess ? "Bu mağazanın önceki sürümden gelen erişimi korunuyor. Henüz ücretli paket veya ödeme kaydı bulunmuyor." : "Bu mağaza için ticari paket kaydı platform yönetimince henüz tamamlanmamış."} Ticari pakete geçmek için yayınlanan seçenekleri inceleyip platform yönetimiyle görüşün. Paket veya deneme süresi bu ekrandan kendiliğinden başlamaz.</p>
          {!data.legacyAccess && <p className="mt-3 text-sm text-muted-foreground">{data.enforcementEnabled ? "Çevrimiçi abonelik denetimi etkin; mağaza için ticari erişim tanımlanması gerekir." : "Ticari erişim denetimi şu anda etkin değildir."}</p>}
          {supportLink && <a className={`${buttonClass} mt-5`} href={supportLink}><Mail size={17} aria-hidden="true" /> Abonelik desteği</a>}
        </section>
      ) : (
        <>
          <section aria-label="Mevcut abonelik" className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="grid gap-6 bg-[#103f32] p-5 text-white sm:p-7 lg:grid-cols-[1.4fr_1fr] lg:items-end">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-white/30 px-2.5 py-1 text-xs font-medium text-white">{subscriptionStateLabel(subscription.state)}</span>
                  <span className="text-xs text-[#b9dfcd]">{billingIntervalLabel(subscription.interval)} · Paket sürümü {subscription.priceVersion}</span>
                </div>
                <h2 className="mt-4 break-words text-2xl font-semibold tracking-tight sm:text-3xl">{subscription.plan}</h2>
                <div className="mt-3 flex flex-wrap items-baseline gap-2"><span className="text-3xl font-semibold sm:text-4xl">{formatSaasMoney(subscription.amountMinor)}</span><span className="text-sm text-[#b9dfcd]">/ {subscription.interval === "MONTH" ? "ay" : "yıl"}</span></div>
                <p className="mt-2 text-sm text-[#b9dfcd]">Aboneliğinize bağlı kayıtlı paket fiyatı{subscription.state === "TRIAL" ? "; deneme borcu değildir." : "."}</p>
                {!subscription.planEnabled && <p className="mt-3 text-sm text-[#d6eadf]">Bu paket yeni aboneliklere kapalı. Yenilemeden önce platform yönetimiyle görüşün.</p>}
              </div>
              <div className="rounded-xl border border-white/20 bg-white/10 p-4">
                <div className="flex items-center gap-3">
                  {subscription.access === "FULL" ? <CheckCircle2 size={22} aria-hidden="true" /> : <LockKeyhole size={22} aria-hidden="true" />}
                  <div><p className="font-semibold">{subscription.access === "FULL" ? "Tam erişim" : "Salt okunur erişim"}</p><p className="text-xs text-[#b9dfcd]">Abonelik karar motoru sonucu</p></div>
                </div>
                <p className="mt-3 border-t border-white/20 pt-3 text-xs leading-5 text-[#d6eadf]">{data.enforcementEnabled ? "Çevrimiçi abonelik denetimi etkin." : "Ticari erişim denetimi henüz etkinleştirilmemiş; bu sonuç mevcut uygulama erişiminizin kesildiği anlamına gelmez."}</p>
              </div>
            </div>
            <dl className="grid gap-5 p-5 sm:grid-cols-2 sm:p-6">
              <div className="flex items-start gap-3"><CalendarDays size={20} className="mt-1 shrink-0 text-muted-foreground" aria-hidden="true" /><div><dt className="text-sm text-muted-foreground">Kayıtlı erişim bitişi</dt><dd className="mt-1 font-semibold">{formatSaasDate(subscription.accessUntil)}</dd></div></div>
              <div className="flex items-start gap-3"><Clock3 size={20} className="mt-1 shrink-0 text-muted-foreground" aria-hidden="true" /><div><dt className="text-sm text-muted-foreground">Ek süre bitişi</dt><dd className="mt-1 font-semibold">{(subscription.state === "ACTIVE" || subscription.state === "PAST_DUE") ? formatSaasDate(subscription.graceUntil) : "Uygulanmaz"}</dd></div></div>
            </dl>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section aria-labelledby="entitlements" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
              <h2 id="entitlements" className="mb-2 font-semibold">Kayıtlı paket kapsamı</h2>
              <p className="mb-4 text-xs leading-5 text-muted-foreground">Bu bilgiler paket sözleşmesindeki kayıtlı limit ve modüllerdir.</p>
              <EntitlementList items={subscription.entitlements} />
            </section>
            <section aria-labelledby="renewal" className="rounded-2xl border border-border bg-card p-5 sm:p-6">
              <h2 id="renewal" className="flex items-center gap-2 font-semibold"><Banknote size={19} aria-hidden="true" /> Yenileme ve ödeme</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">Yenileme, paket değişikliği ve iptal talepleri platform yönetimi tarafından değerlendirilir. Banka transferi yalnızca tutar ve ödeme açıklaması doğrulandıktan sonra yapılmalıdır. Erişim süresi, doğrulanmış ödeme kaydedildiğinde güncellenir.</p>
              {bank ? (
                <dl className="mt-4 space-y-3 rounded-xl bg-muted/70 p-4 text-sm">
                  <div><dt className="text-xs text-muted-foreground">Alıcı</dt><dd className="mt-1 break-words font-medium">{bank.beneficiary}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">IBAN</dt><dd className="mt-1 break-all font-mono text-sm font-semibold" data-testid="configured-bank-iban">{bank.iban}</dd></div>
                </dl>
              ) : <p className="mt-4 rounded-lg bg-muted/70 p-3 text-sm text-muted-foreground">Bu abonelik için doğrulanmış transfer bilgileri yayınlanmamıştır. Bankaya ödeme göndermeden önce platform yönetimine danışın.</p>}
              {renewalLink ? <a href={renewalLink} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"><Mail size={17} aria-hidden="true" /> Yenileme / paket talebi</a> : <p className="mt-4 text-xs leading-5 text-muted-foreground">Destek iletişimi henüz yayınlanmamıştır. Mevcut platform yöneticinize ulaşın.</p>}
              <p className="mt-3 text-xs text-muted-foreground">Kart bilgisi alınmaz; otomatik kart çekimi yapılmaz.</p>
            </section>
          </div>
        </>
      )}

      {data.freeAccess && <OwnerOnboarding />}

      <section id="odemeler" aria-labelledby="payments" className="scroll-mt-4 overflow-hidden rounded-2xl border border-border bg-card">
        <header className="border-b border-border p-5 sm:px-6"><h2 id="payments" className="flex items-center gap-2 font-semibold"><ReceiptText size={19} aria-hidden="true" /> Ödeme geçmişi</h2><p className="mt-1 text-xs text-muted-foreground">Platform abonelik ödemeleri; mağazanızın kasa veya muhasebe hareketleri değildir. Tarihler Türkiye saatine göredir.</p></header>
        {payments.length ? (
          <div className="divide-y divide-border">
            {payments.map(payment => (
              <article key={payment.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_1.2fr_auto] sm:items-center sm:px-6" data-testid="subscription-payment">
                <div className="min-w-0"><p className="font-semibold">{formatSaasMoney(payment.amountMinor)}</p><p className="mt-1 text-xs text-muted-foreground">{formatSaasDate(payment.receivedAt)}</p></div>
                <div className="text-sm"><p>{billingIntervalLabel(payment.price.interval)} · Paket sürümü {payment.price.version}</p><p className="mt-1 break-words text-xs text-muted-foreground">{formatSaasDate(payment.periodStart)} → {formatSaasDate(payment.periodEnd)}</p></div>
                <div className="text-left sm:text-right">
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${payment.reversal ? "bg-muted text-muted-foreground" : "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-100"}`}>{payment.reversal ? "Ters kayıt ile düzeltildi" : "Doğrulandı"}</span>
                  {payment.reversal && <p className="mt-1 text-xs text-muted-foreground">{formatSaasDate(payment.reversal.createdAt)}</p>}
                </div>
              </article>
            ))}
          </div>
        ) : <p className="px-5 py-9 text-center text-sm text-muted-foreground">{data.page > 1 ? "Bu sayfada başka ödeme bulunmuyor." : "Henüz doğrulanmış bir abonelik ödemesi bulunmuyor."}</p>}
        {(data.page > 1 || data.hasNext) && <nav aria-label="Ödeme sayfaları" className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 sm:px-6"><div className="flex flex-wrap gap-2">{data.page > 1 && <Link href={`/subscription?sayfa=${data.page - 1}#odemeler`} className={buttonClass}>Önceki</Link>}{data.hasNext && <Link href={`/subscription?sayfa=${data.page + 1}#odemeler`} className={buttonClass}>Sonraki</Link>}</div><span className="text-sm text-muted-foreground">Sayfa {data.page}</span></nav>}
      </section>
    </main>
  );
}
