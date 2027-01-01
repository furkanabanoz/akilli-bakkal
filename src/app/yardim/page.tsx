import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BookOpen, Package, ReceiptText, ShieldCheck, Wallet } from "lucide-react";
import { supportEmail, supportHref } from "@/lib/saas/customer-presentation";
import { paidBillingEnabled } from "@/lib/saas/commercial-mode";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";

export const metadata: Metadata = {
  title: "Başlangıç ve hesap yardımı",
  description: "Akıllı Bakkal işletme hesabı, ilk kurulum, e-posta doğrulama ve giriş sorunları için yardım.",
};
export const dynamic = "force-dynamic";

const setup = [
  { icon: Package, title: "Ürün kataloğunu hazırlayın", detail: "Ürün kartlarına barkod, satış fiyatı, maliyet, KDV, birim ve başlangıç stok bilgilerinizi ekleyin. Toplu içe aktarmadan önce örnek dosyayla alanları kontrol edin." },
  { icon: Wallet, title: "Kasayı ve yetkileri hazırlayın", detail: "İşletmenizin kasa açılış tutarını doğrulayın. Personel için ayrı kullanıcı hesapları ve uygun roller belirleyin." },
  { icon: ReceiptText, title: "İlk satışınızı kontrol edin", detail: "Barkodu okutun, sepeti ve ödeme yöntemini kontrol edin. Satış geçmişinden fiş, stok ve kasa hareketlerini karşılaştırın." },
  { icon: ShieldCheck, title: "Raporları ve önerileri inceleyin", detail: "Günlük raporlar ve Akıllı Asistan ile stok, nakit ve satın alma kararlarını değerlendirin. Tahminlerin veri kapsamı ve varsayımlarına dikkat edin." },
];
const answers = [
  { q: "Otomatik kayıt kapalıyken nasıl başlayabilirim?", a: "Platform yöneticisinden işletmeniz için tek kullanımlık davet isteyin. Yalnız size gönderilen e-posta bağlantısını açıp kendi parolanızı belirleyin. Davet 24 saat geçerlidir. Otomatik parola sıfırlama e-posta hizmeti kapalıysa çalışmaz; parolanızı güvenle saklayın.", href: "/davet", link: "Davet etkinleştirme sayfası" },
  { q: "Kayıt oldum ama e-posta gelmedi. Ne yapmalıyım?", a: "E-posta adresinizi doğru yazdığınızdan emin olun. Gelen kutusu ve istenmeyen e-posta klasörünü kontrol edin. Yeni hesap açmak yerine doğrulama bağlantısını yeniden isteyin. Sistem geçici hizmet uyarısı veriyorsa platform yöneticisinden kayıt sırasında kullandığınız e-posta adresine özel doğrulama bağlantısı isteyebilirsiniz. Kayıt parolanız değişmez; ikinci bir hesap açılmaz.", href: "/verify-email/resend", link: "Bağlantıyı yeniden iste" },
  { q: "Doğrulama bağlantısının süresi doldu.", a: "Doğrulama bağlantısı 24 saat geçerlidir ve tek kullanımlıktır. Her bağlantının süresi ayrıdır. Hesabınızı ilk kez doğruladığınızda o hesaba ait bütün doğrulama bağlantıları geçersiz olur.", href: "/verify-email/resend", link: "Yeni bağlantı iste" },
  { q: "Doğruladım ama giriş yapamıyorum.", a: "Kayıt sırasında kullandığınız adresi ve parolanızı kontrol edin. Bir personel hesabı kullanıyorsanız hesabınızın aktif olup olmadığını işletme yöneticinize sorun.", href: "/login", link: "Giriş ekranı" },
  { q: "Parolamı unuttum.", a: "Şifre sıfırlama sayfasında hesabınıza kayıtlı e-posta adresini girin. Geçerli sıfırlama bağlantısının kullanılması için 15 dakikalık süre vardır.", href: "/forgot-password", link: "Şifremi unuttum" },
  { q: "Başka mağazaların verilerini görebilir miyim?", a: "Ürün, satış, cari ve finans kayıtları giriş yapan kullanıcının mağazasıyla sınırlandırılır. Her işletme kendi hesabını ve personel yetkilerini yönetir." },
  { q: "Akıllı Asistan ne yapar?", a: "Kayıtlı satış, stok ve finans verilerinden karar desteği üretir. Önerileri işletme sahibi değerlendirmelidir. Tahminler garanti değildir." },
  { q: "Çevrimdışı kullanım var mı?", a: "Çevrimdışı POS, önceden hazırlanmış ve yetkilendirilmiş cihazlarda kullanılabilir. Bağlantı döndüğünde senkronizasyon durumunu kontrol edin. Diğer işlemler bağlantı gerektirebilir." },
];

export default function HelpPage() {
  const contact = supportHref(supportEmail(process.env.SAAS_SUPPORT_EMAIL), "Akıllı Bakkal hesap ve kullanım desteği");
  const free = !paidBillingEnabled();
  const registrationUnavailable = Boolean(accountEmailAvailabilityError());
  return <div className="min-h-dvh bg-background text-foreground">
    <header className="border-b border-border bg-card"><nav aria-label="Ana gezinme" className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-8">
      <Link href="/tanitim" className="inline-flex items-center gap-2 font-semibold"><Image src="/icons/icon-192.png" width={36} height={36} className="rounded-lg" alt="" /> Akıllı Bakkal</Link>
      <div className="flex flex-wrap items-center gap-4 text-sm font-medium"><Link href="/tanitim#ozellikler" className="hover:underline">Özellikler</Link><Link href="/login" className="hover:underline">Giriş yap</Link><Link href="/register" className="rounded-lg bg-emerald-700 px-4 py-2.5 text-white hover:bg-emerald-800">Hesap oluştur</Link></div>
    </nav></header>
    <main className="mx-auto max-w-6xl px-4 py-12 sm:px-8 sm:py-16">
      <BookOpen size={30} className="text-brand-600" aria-hidden="true" />
      <h1 className="mt-4 text-4xl font-semibold tracking-tight">Başlangıç ve hesap yardımı</h1>
      <p className="mt-4 max-w-2xl text-muted-foreground">Yeni mağazanızı hazırlayın, hesabınıza erişin ve günlük işlemlerinizi güvenle başlatın. {free ? "Ücretsiz kullanım için kart veya banka bilgisi gerekmez." : "Hesap açmak otomatik olarak ödeme başlatmaz."}</p>
      {registrationUnavailable && <div role="status" className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><p className="font-semibold">Otomatik e-posta hizmeti geçici olarak kapalı.</p><p className="mt-1">Yeni işletme daveti veya önceki kaydınız için doğrulama bağlantısı isteyebilirsiniz. Parola sıfırlama şu anda kullanılamaz.</p><Link href="/register" className="mt-2 inline-block font-semibold underline">Kayıt ve davet seçenekleri</Link>{!contact && <p className="mt-2">Henüz herkese açık destek adresi tanımlanmadı.</p>}</div>}
      <section className="mt-8 grid gap-3 sm:grid-cols-3" aria-label="Hesap işlemleri">
        {[["/register","İşletme hesabı oluştur"],["/verify-email/resend","Doğrulama bağlantısını yeniden iste"],["/forgot-password","Parolayı sıfırla"]].map(([href,label]) => <Link key={href} href={href} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm font-semibold hover:bg-muted">{label}<ArrowRight size={18} className="shrink-0 text-brand-600" aria-hidden="true" /></Link>)}
      </section>
      <section className="mt-14" aria-labelledby="setup"><h2 id="setup" className="text-2xl font-semibold">İlk mağaza kurulumu</h2><div className="mt-6 grid gap-4 sm:grid-cols-2">{setup.map(({icon: Icon,title,detail}) => <article key={title} className="rounded-xl border border-border bg-card p-5"><Icon className="text-brand-600" size={25} aria-hidden="true" /><h3 className="mt-3 font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{detail}</p></article>)}</div></section>
      <section className="mt-14" aria-labelledby="questions"><h2 id="questions" className="text-2xl font-semibold">Sık karşılaşılan sorunlar</h2><div className="mt-6 divide-y divide-border rounded-xl border border-border bg-card px-5">{answers.map(item => <details key={item.q} className="py-4"><summary className="cursor-pointer font-medium">{item.q}</summary><p className="mt-3 text-sm leading-6 text-muted-foreground">{item.a}</p>{item.href && <Link className="mt-3 inline-block text-sm font-semibold text-brand-600 hover:underline" href={item.href}>{item.link}</Link>}</details>)}</div></section>
      {contact && <section className="mt-10 rounded-xl bg-muted p-5"><h2 className="font-semibold">Desteğe mi ihtiyacınız var?</h2><p className="mt-2 text-sm text-muted-foreground">Parolanızı, doğrulama bağlantınızı veya müşteri bilgilerinizi paylaşmayın.</p><a className="mt-3 inline-block font-semibold text-brand-600 hover:underline" href={contact}>İletişime geçin</a></section>}
    </main>
    <footer className="border-t border-border bg-card"><div className="mx-auto flex max-w-6xl flex-wrap gap-5 px-4 py-7 text-sm text-muted-foreground sm:px-8"><Link href="/tanitim">Akıllı Bakkal</Link><Link href="/tanitim#guvenlik">Veri güvenliği</Link><Link href="/login">Giriş yap</Link></div></footer>
  </div>;
}
