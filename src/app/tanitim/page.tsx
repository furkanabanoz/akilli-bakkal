import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, BarChart3, Banknote, Boxes, ChartNoAxesCombined, CircleHelp, ClipboardCheck, FileSpreadsheet, PackageCheck, ReceiptText, ShoppingCart, Store, Truck, UsersRound, Wallet } from "lucide-react";
import { EntitlementList } from "@/components/saas/entitlement-list";
import { billingIntervalLabel, formatSaasMoney, supportEmail, supportHref } from "@/lib/saas/customer-presentation";
import { freeAccessEntitlements, publishedSaasPlans } from "@/lib/saas/customer-portal";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";
import { paidBillingEnabled } from "@/lib/saas/commercial-mode";

export const metadata: Metadata = {
  title: "Market ve işletme yönetimi",
  description: "Akıllı Bakkal ile satış, stok, müşteri, tedarikçi, kasa ve muhasebe süreçlerini tek çalışma alanından yönetin. Türkiye için yayınlanan abonelik seçeneklerini inceleyin.",
};
// Prices may be revised or unpublished by the platform operator; never serve stale prices at build time.
export const dynamic = "force-dynamic";

const features = [
  { icon: ShoppingCart, title: "Hızlı satış noktası", description: "Barkodlu satış, ödeme yöntemleri, veresiye, iade ve satış geçmişi tek akışta." },
  { icon: Boxes, title: "Ürün ve stok", description: "Ürün kartları, stok sayımları, fiyat geçmişi ve kritik stok takibi." },
  { icon: UsersRound, title: "Cari hesaplar", description: "Müşteri ve tedarikçi bakiyeleri, tahsilat, ödeme ve alış kayıtları." },
  { icon: Wallet, title: "Kasa ve giderler", description: "Kasa hareketlerini, işletme giderlerini ve ödeme dağılımlarını takip edin." },
  { icon: FileSpreadsheet, title: "Muhasebe ve raporlar", description: "Satış ve finans kayıtlarınızı dönem bazında inceleyin, rapor alın." },
  { icon: ChartNoAxesCombined, title: "Akıllı Asistan", description: "Kayıtlı verilerden stok, satın alma ve nakit kararlarınıza yönelik önerileri inceleyin." },
];

const flow = [
  { icon: Store, title: "İşletme hesabını oluştur", detail: "Hesap açın ve e-posta doğrulamasını tamamlayın." },
  { icon: ClipboardCheck, title: "Paketini belirle", detail: "Yayınlanmış planları karşılaştırın; platform yönetimiyle kayıt ve dönem koşullarını doğrulayın." },
  { icon: Banknote, title: "Ödeme ve erişim", detail: "Banka ödemesi doğrulandıktan sonra ilgili abonelik kaydı güncellenir." },
];

const faqs = [
  { question: "Hangi işletmeler için uygun?", answer: "Akıllı Bakkal, özellikle bakkal, market ve barkodlu perakende işletmelerinin satış, ürün, stok ve ticari hesap süreçlerini bir araya getirmek için tasarlanmıştır." },
  { question: "Ödemeler nasıl alınır?", answer: "İlk ticari aşamada doğrulanmış banka transferi kullanılır. Kart bilgisi alınmaz ve otomatik çekim yapılmaz. Hesabınıza özel ödeme bilgileri abonelik merkezi veya platform yöneticisi üzerinden doğrulanmalıdır." },
  { question: "Paketimi nasıl değiştiririm veya yenilerim?", answer: "İşletme sahibi olarak abonelik merkezinden kayıtlı paketinizi ve dönemlerinizi inceleyebilirsiniz. Yenileme, paket değişikliği ve iptal talepleri platform yönetimiyle doğrulanır." },
  { question: "Yeni hesap açınca ücretli abonelik otomatik başlar mı?", answer: "Hayır. İşletme hesabı oluşturma işlemi tek başına ücretli paket veya deneme süresi başlatmaz; ticari kayıt platform yönetimi tarafından ayrıca tanımlanır." },
];

const primaryButton = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#1a7958] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#126345] focus-visible:outline-2 focus-visible:outline-offset-2";
const outlineButton = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2";

function ApplicationOverview() {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-[1.65rem] bg-[#103f32] p-4 text-white shadow-2xl shadow-[#103f32]/20 sm:p-7" aria-label="Akıllı Bakkal modül görünümü">
      <div className="absolute -right-36 -top-32 size-96 rounded-full border-[62px] border-[#a2eed1]/5" aria-hidden="true" />
      <div className="relative flex items-center justify-between gap-2 border-b border-white/15 pb-4">
        <span className="flex items-center gap-2 text-sm font-semibold"><Store size={20} aria-hidden="true" /> İşletme çalışma alanı</span>
        <span className="rounded-full border border-white/20 px-2.5 py-1 text-[11px] text-[#c8eee0]">Modül görünümü</span>
      </div>
      <div className="relative mt-5 grid gap-3 sm:grid-cols-[1.1fr_0.9fr]">
        <div className="flex min-w-0 flex-col justify-between rounded-2xl bg-[#e6f4ea] p-5 text-[#103f32]">
          <div className="mb-7 flex size-12 items-center justify-center rounded-xl bg-[#cde9d6]"><ShoppingCart size={26} aria-hidden="true" /></div>
          <div><p className="text-[13px] font-medium text-[#426957]">Satış noktası</p><p className="mt-1 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">Kasadan<br />stok kaydına.</p><div className="mt-4 flex flex-wrap gap-1.5"><span className="rounded-full bg-[#cde9d6] px-2.5 py-1 text-xs">Satış</span><span className="rounded-full bg-[#cde9d6] px-2.5 py-1 text-xs">İade</span><span className="rounded-full bg-[#cde9d6] px-2.5 py-1 text-xs">Veresiye</span></div></div>
        </div>
        <div className="grid gap-3">
          <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 p-4"><div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#c8eee0]/10"><PackageCheck size={23} aria-hidden="true" /></div><div><p className="font-medium">Ürün ve stok</p><p className="mt-1 text-xs text-[#b8dacc]">Katalog ve sayım</p></div></div>
          <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 p-4"><div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#c8eee0]/10"><ReceiptText size={23} aria-hidden="true" /></div><div><p className="font-medium">Cari hesaplar</p><p className="mt-1 text-xs text-[#b8dacc]">Tahsilat ve ödeme</p></div></div>
          <div className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/10 p-4"><div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#c8eee0]/10"><BarChart3 size={23} aria-hidden="true" /></div><div><p className="font-medium">Raporlar</p><p className="mt-1 text-xs text-[#b8dacc]">Satış ve maliyet</p></div></div>
        </div>
      </div>
      <div className="relative mt-3 flex items-center gap-3 rounded-2xl border border-white/15 bg-[#184c3b] p-4"><Truck size={20} aria-hidden="true" /><p className="text-sm font-medium">Satın alma ve tedarikçi yönetimi</p></div>
    </div>
  );
}

export default async function MarketingPage() {
  const free = !paidBillingEnabled();
  const registrationUnavailable = Boolean(accountEmailAvailabilityError());
  const freeFlow = [
    { icon: Store, title: registrationUnavailable ? "İşletme daveti iste" : "İşletme hesabını oluştur", detail: registrationUnavailable ? "Platform yöneticisinden kişiye özel davet al ve kendi parolanı belirle." : "Hesabını aç, e-posta adresini doğrula." },
    { icon: ClipboardCheck, title: "Mağazanı hazırla", detail: "Ürünlerini, kasa ve işletme bilgilerini ekle." },
    { icon: PackageCheck, title: "Ücretsiz kullan", detail: "Satışa başla. Ücretli üyelik, kart veya deneme süresi gerekmez." },
  ];
  const freeFaqs = [
    faqs[0],
    { question: "Akıllı Bakkal ücretli mi?", answer: "Şu anda ücretsiz kullanım açık. Abonelik ücreti yok; banka veya kart bilgisi gerekmez." },
    { question: "Ücretsiz kullanım bir deneme mi?", answer: "Hayır. Ücretsiz erişimin abonelik kaynaklı bir bitiş tarihi veya paket kotası yoktur. Normal işlem güvenliği ve teknik sınırlar geçerlidir." },
    { question: "Ücretli abonelik otomatik başlar mı?", answer: "Hayır. Ücretli üyelik veya ödeme kendiliğinden başlamaz." },
  ];
  const email = supportEmail(process.env.SAAS_SUPPORT_EMAIL);
  const contact = supportHref(email, free ? "Akıllı Bakkal ücretsiz kullanım desteği" : "Akıllı Bakkal paket ve satış bilgisi");
  let catalog: Awaited<ReturnType<typeof publishedSaasPlans>> | null = null;
  try { catalog = await publishedSaasPlans(); } catch { /* Do not present fallback or stale commercial prices. */ }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <nav className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-7 lg:px-10" aria-label="Ana gezinme">
          <Link href="/tanitim" aria-label="Akıllı Bakkal tanıtım" className="inline-flex shrink-0 items-center gap-2.5 font-semibold tracking-tight"><Image src="/icons/icon-192.png" width={37} height={37} alt="" className="rounded-lg" /><span className="text-lg">Akıllı Bakkal</span></Link>
          <div className="order-3 flex w-full flex-wrap gap-5 pt-1 text-sm font-medium text-muted-foreground md:order-0 md:w-auto md:pt-0"><a className="hover:text-foreground" href="#ozellikler">Özellikler</a><a className="hover:text-foreground" href="#paketler">{free ? "Ücretsiz kullanım" : "Paketler"}</a><a className="hover:text-foreground" href="#nasil-calisir">Nasıl çalışır?</a><Link className="hover:text-foreground" href="/yardim">Yardım</Link></div>
          <div className="flex flex-wrap items-center gap-2"><Link href="/login" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-4">Giriş yap <ArrowRight size={16} aria-hidden="true" /></Link><Link href="/register" className={primaryButton}>{registrationUnavailable ? "Kayıt seçenekleri" : "Hesap oluştur"}</Link></div>
        </nav>
      </header>
      <main className="[overflow-wrap:anywhere]">
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 sm:px-7 sm:py-20 lg:grid-cols-[0.95fr_1.05fr] lg:gap-16 lg:px-10 lg:py-24">
          <div className="min-w-0">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Türkiye’deki perakende işletmeleri için</p>
            <h1 className="text-balance text-4xl font-semibold leading-[1.06] tracking-[-0.045em] sm:text-5xl lg:text-6xl">Mağazanız.<br /> Tüm işleriniz.<br /><span className="text-brand-600">Tek sistemde.</span></h1>
            <p className="mt-6 max-w-lg text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">Satış yapmak, stoğu izlemek ve işletmenin hesabını tutmak için farklı araçlar arasında geçiş yapmak zorunda kalmayın. Günlük operasyonlarınızı Akıllı Bakkal&apos;da bir araya getirin.</p>
            <div className="mt-8 flex flex-wrap gap-3">{free ? <><Link className={primaryButton} href="/register">{registrationUnavailable ? "Davetle ücretsiz başla" : "Ücretsiz başla"} <ArrowRight size={17} aria-hidden="true" /></Link><Link className={outlineButton} href="/demo">Misafir olarak dene <ArrowRight size={17} aria-hidden="true" /></Link></> : <><a className={primaryButton} href="#paketler">Paketleri incele <ArrowDown size={17} aria-hidden="true" /></a><Link className={outlineButton} href="/demo">Misafir olarak dene <ArrowRight size={17} aria-hidden="true" /></Link></>}</div>
            {registrationUnavailable && <p role="status" className="mt-4 max-w-lg rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950">Otomatik kayıt ve e-posta ile parola sıfırlama şu anda kullanılamıyor. Mevcut doğrulanmış hesaplarla giriş yapılabilir. Yeni işletmeler için <Link href="/register" className="font-semibold underline">kişiye özel davet seçeneklerine</Link> bakın.</p>}
          </div>
          <ApplicationOverview />
        </section>

        <section id="ozellikler" className="scroll-mt-6 border-y border-border bg-card py-14 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-7 lg:px-10">
            <div className="mb-9 max-w-2xl"><h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Mağazanın günlük işi neyse, burada.</h2><p className="mt-3 text-muted-foreground">{free ? "Tüm işletme yönetimi modülleri ücretsiz kullanıma açık." : "Paket kapsamınıza göre kullanabileceğiniz işletme yönetimi modülleri."}</p></div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map(({ icon: Icon, title, description }) => <article key={title} className="rounded-2xl border border-border p-6"><div className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Icon size={22} aria-hidden="true" /></div><h3 className="mt-5 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p></article>)}
            </div>
          </div>
        </section>

        <section id="paketler" aria-labelledby="pricing-title" className="mx-auto max-w-7xl scroll-mt-6 px-4 py-14 sm:px-7 sm:py-20 lg:px-10">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-5"><div><h2 id="pricing-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">{free ? "Ücretsiz işletme yönetimi" : "İşletmenize uygun paket"}</h2><p className="mt-3 text-muted-foreground">{free ? "Türkiye’deki işletmelerin kolayca yararlanabilmesi için ücretsiz kullanım açıldı." : "Yayınlanan güncel paket ve dönem fiyatları Türk lirası olarak gösterilir."}</p></div>{!free && contact && <a className={outlineButton} href={contact}>Paket danışmanlığı <ArrowRight size={17} aria-hidden="true" /></a>}</div>
          {free ? <article data-testid="free-access-plan" className="grid gap-6 overflow-hidden rounded-2xl border border-brand-200 bg-card p-6 sm:p-8 lg:grid-cols-[1fr_1.2fr]"><div className="flex flex-col justify-center"><h3 className="text-xl font-semibold">Ücretsiz erişim</h3><p className="mt-3 text-5xl font-semibold tracking-tight text-brand-600">₺0</p><p className="mt-3 text-sm text-muted-foreground">Abonelik ücreti ve deneme bitişi yok. Kart veya banka bilgisi gerekmez.</p><Link className={primaryButton + " mt-6 w-fit"} href="/register">İşletme hesabı oluştur <ArrowRight size={17} aria-hidden="true" /></Link></div><div><EntitlementList items={freeAccessEntitlements()} /><p className="mt-3 text-xs leading-5 text-muted-foreground">Paket kotası uygulanmaz; güvenlik, rol ve normal teknik sınırlar geçerlidir.</p></div></article> : !catalog ? <div role="status" className="rounded-2xl border border-border bg-card p-7"><p className="font-semibold">Paket bilgilerine şu anda ulaşılamıyor.</p><p className="mt-2 text-sm text-muted-foreground">Doğrulanmış fiyatlar yüklenmeden bir ücret gösterilmeyecektir. Lütfen daha sonra tekrar kontrol edin.</p></div>
            : catalog.length ? <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{catalog.map(price => <article key={`${price.code}:${price.interval}`} className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-6" data-testid="public-plan"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 break-words text-xl font-semibold">{price.plan}</h3><span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">{billingIntervalLabel(price.interval)}</span></div><div className="my-5 border-b border-border pb-5"><p className="text-3xl font-semibold tracking-tight tabular-nums">{formatSaasMoney(price.amountMinor)}</p><p className="mt-1 text-sm text-muted-foreground">{price.interval === "MONTH" ? "Aylık" : "Yıllık"} kayıtlı paket fiyatı</p></div><EntitlementList items={price.entitlements} /><div className="mt-auto pt-6"><Link className={`${primaryButton} w-full`} href="/register">İşletme hesabı oluştur <ArrowRight size={17} aria-hidden="true" /></Link>{contact && <a className="mt-3 inline-flex w-full justify-center text-sm font-medium text-brand-600 underline-offset-4 hover:underline" href={supportHref(email, `${price.plan} ${billingIntervalLabel(price.interval)} paket talebi`) ?? contact}>Bu paket hakkında görüş</a>}</div></article>)}</div>
              : <div className="rounded-2xl border border-border bg-card p-7"><p className="font-semibold">Henüz yayınlanmış bir paket bulunmuyor.</p><p className="mt-2 text-sm text-muted-foreground">Paketler ve ücretler platform yönetimince yayınlandığında bu alanda görünür.</p>{contact && <a className={`${outlineButton} mt-5`} href={contact}>Paket bilgisi iste <ArrowRight size={17} aria-hidden="true" /></a>}</div>}
          <p className="mt-5 text-xs leading-5 text-muted-foreground">{free ? "Ücretli abonelik veya ödeme otomatik başlamaz." : "Hesap oluşturmak tek başına abonelik başlatmaz. Ticari koşullar ve ödeme tutarı abonelik kaydı sırasında doğrulanır."}</p>
        </section>

        <section id="nasil-calisir" className="scroll-mt-6 border-y border-border bg-card py-14 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-7 lg:px-10"><h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Başlamak için üç adım</h2><div className="mt-8 grid gap-4 md:grid-cols-3">{(free ? freeFlow : flow).map(({ icon: Icon, title, detail }) => <article key={title} className="rounded-2xl bg-muted/50 p-6"><Icon size={26} className="text-brand-600" aria-hidden="true" /><h3 className="mt-4 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{detail}</p></article>)}</div></div>
        </section>

        <section id="guvenlik" className="border-b border-border bg-card py-14 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-7 lg:px-10">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">İşletmenize özel çalışma alanı</h2>
            <div className="mt-7 grid gap-4 sm:grid-cols-3">
              <article className="rounded-xl border border-border p-5"><h3 className="font-semibold">Ayrı mağaza kayıtları</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">Ürünler, satışlar, cari hesaplar ve finans kayıtları mağazaya göre sınırlandırılır.</p></article>
              <article className="rounded-xl border border-border p-5"><h3 className="font-semibold">Personel yetkileri</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">İşletme sahibi, yönetici ve kasiyer rolleriyle çalışma alanlarınızı yönetin.</p></article>
              <article className="rounded-xl border border-border p-5"><h3 className="font-semibold">Hesap doğrulama</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{registrationUnavailable ? "Doğrulanmış hesaplar ve kişiye özel işletme davetleriyle giriş yapılır. Otomatik parola sıfırlama geçici olarak kapalı." : "Giriş öncesi e-posta doğrulaması ve hesap kurtarma akışı sunulur."}</p></article>
            </div>
            <Link href="/yardim" className={outlineButton + " mt-6"}>Başlangıç ve hesap yardımını incele <ArrowRight size={17} aria-hidden="true" /></Link>
          </div>
        </section>

        <section className="mx-auto grid max-w-7xl gap-7 px-4 py-14 sm:px-7 sm:py-20 lg:grid-cols-[0.7fr_1.3fr] lg:gap-14 lg:px-10">
          <div><CircleHelp size={25} className="mb-4 text-brand-600" aria-hidden="true" /><h2 className="text-3xl font-semibold tracking-tight">Sık sorulan sorular</h2>{contact && <a className="mt-4 inline-flex items-center gap-2 font-medium text-brand-600" href={contact}>Bize ulaşın <ArrowRight size={17} aria-hidden="true" /></a>}</div>
          <div className="divide-y divide-border border-y border-border">{(free ? freeFaqs : faqs).map(faq => <details key={faq.question} className="group py-4"><summary className="cursor-pointer text-sm font-semibold leading-6 sm:text-base">{faq.question}</summary><p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{faq.answer}</p></details>)}</div>
        </section>
      </main>
      <footer className="bg-[#103f32] text-white"><div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-9 sm:px-7 lg:flex-row lg:items-center lg:justify-between lg:px-10"><div><p className="text-lg font-semibold">Akıllı Bakkal</p><p className="mt-1 text-sm text-[#b9dfcd]">Türkiye için market ve işletme yönetimi.</p></div><div className="flex flex-wrap gap-5 text-sm text-white"><Link className="hover:underline" href="/login">Giriş yap</Link><Link className="hover:underline" href="/register">Hesap oluştur</Link><Link className="hover:underline" href="/subscription">Abonelik merkezi</Link><Link className="hover:underline" href="/yardim">Yardım</Link><a className="hover:underline" href="#guvenlik">Veri güvenliği</a>{contact && <a className="hover:underline" href={contact}>İletişim</a>}</div></div></footer>
    </div>
  );
}
