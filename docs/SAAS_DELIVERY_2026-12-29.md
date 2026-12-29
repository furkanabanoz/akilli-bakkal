# Akıllı Bakkal Türkiye SaaS — bütünleşik pilot teslimi (29.12.2026)

**Durum:** Türkiye SaaS kodu bütünleştirildi; izole pilot doğrulaması başarılı olan alanlar aşağıda. Bu kayıt canlı yayın veya ticari üretim onayı değildir. `SAAS_PLATFORM_ENABLED` ve `SAAS_ENFORCE_SUBSCRIPTIONS` varsayılan kapalıdır.

## Uygulama

| Alan | Teslim |
|---|---|
| SaaS mimarisi | Mağaza kapsamı korunur; platform kimliği, makbuz ve audit kayıtları mağaza finansal kayıtlarından ayrıdır. |
| Abonelik karar motoru | Deneme, aktif, ek süre, iptal ve askı; geçersiz paket fail-closed. Yeni yazımlar modül/koltuk/ürün kotası ile kontrol edilir. Eski kayıtlar, düzeltmeler, tahsilat ve kasa kapanışı korunur; geçmiş silinmez. POS paketi stok/kasa gerektirir. |
| DB/migration | 59 migration; gerçek ödeme/audit içeren eski SaaS taslağı otomatik tahminle dönüştürülmez. Mevcut mağazalar açıkça grandfather edilir; yeni mağazalar edilmez. Fiyat, makbuz, ters kayıt ve denetim append-only; RLS varsayılan ret. |
| Super Admin | Ayrı kimlik, scrypt, TOTP ve tek kullanımlı kod, AES-GCM, DB session/revoke, exact Origin, DB throttling, bağımsız CLI provisioning. Varsayılan kapalı. |
| Yönetici UI | `/platform/login`, `/platform`: işletme arama, abone durumu, paket/fiyat sürümleri, deneme atama, doğrulanmış ödeme, ters kayıt, audit, çıkış. |
| Ücretli paket/ödeme | TRY kuruş, aylık/yıllık takvim dönemi, idempotency, banka hesap referansı, doğrulanmış manuel tahsilat, eski sözleşme fiyatı korunur. Sıfır fiyatlı paket yayınlanmaz; ücretsiz dönem deneme üzerinden. |
| Müşteri merkezi | `/subscription` yalnız OWNER; abonelik, kayıtlı haklar, ödeme geçmişi ve destek. Doğrulanmış banka yapılandırması yoksa transfer bilgisi yok. `/subscription-required` erişim açıklaması. |
| Ticari site | `/tanitim` kamuya açık; canlıya yayınlanmış en güncel fiyat sürümleri, işlevler, giriş ve destek bağlantıları. Gerçek fiyat, IBAN, sözleşme veya ödeme sağlayıcısı uydurulmadı. |

## Çalıştırılmış testler (geçici, loopback Prisma Dev PostgreSQL/PGlite)

- 59 migration deploy, migrate status, schema diff sıfır, Prisma validate.
- 68 dosya / **602 birim testi** geçti (son kontrol).
- 4 dosya / **14 SaaS entegrasyon testi** geçti (son kontrol): auth; billing; tenant access; RLS/migration. Ayrı düşük yetkili rol bile platform satırlarını okuyamadı; quota eşzamanlılığı, askı, legacy erişim, audit ve ödeme tersleme doğrulandı.
- Tam commerce regresyonu **111 geçti / 2 koşullu atlandı / 0 başarısız**; ayrıca 6 Akıllı Asistan kampanya regresyonu hedefli geçti; dinamik test import yerine statik mock uyumu kullanıldı. Beklentiler değiştirilmedi.
- Eski sentetik mağaza/satış/cari/stok migration uyumluluk testi: **1/1 geçti**; yeni kayıt erişim varsayılanı ayrıca doğrulandı.
- TypeScript, sıfır uyarılı ESLint, güvenlik envanteri (79 action, 19 yöntem / 18 rota, 46 sunucu sayfası), Turbopack build ve 74 manifestte özel dosya izi bulunmaması geçti; son üretim derlemesinde de 74 manifest doğrulandı.
- Prisma üretimi yeniden üretilebilir; üretilen client diff'i manuel kaynağa dahil edilmez. CI ve build önce `prisma generate` çalıştırır.

## Canlıya geçmeden kapanacak kapılar

1. Native PostgreSQL tam entegrasyon, migration compatibility, fiziksel hedef/restore ve Chromium kabulü. Bu executor'da native PostgreSQL ve Chromium ikilisi bulunmadığından yeni browser koşusuna geçti denmez. `node scripts/test-procurement.mjs --saas-platform` ayrı fiziksel olarak doğrulanmış yerel küme ve rastgele kimlik sırrı ile çalışır. Mevcut CI ayrıca müşteri portalı E2E'yi içerir.
2. Offline POS: mevcut kuyruk ve idempotent makbuz korunur, sonradan ticari reddedilen kayıt conflict/REVIEW kalır; silinmez. Geçerli satışın abonelik sınırı öncesinde yapıldığına dair güvenilir server-imzalı yetki süresi ve offline cihaz enrollment entegrasyonu tamamlanmadan enforcement canlıda açılmamalıdır. Saatin tek başına güvenilir delil olduğu varsayılmaz. Gerçek 10 kasa ve offline kurtarma kabulü yapılmalı.
3. Üretim veritabanı backup/restore sonrası staging rehearsal, mevcut mağaza örneklerinin erişimi, ayrı yönetim origin/HTTPS, MFA anahtar yönetimi, korumalı operatör provisioning ve audit/alert izleme. `docs/SAAS_ADMIN_AUTH_GUIDE.md`.
4. Operatörün gerçek paketleri, fiyatları, vergilendirme/fatura süreci, destek adresi, banka hesap sahipliği ve Türkiye ticari sözleşme/mahremiyet metinleri doğrulanmalı. Kartlı/otomatik yenileme sağlayıcısı bu aşamada seçilmedi, kart verisi toplanmıyor ve gerçek para işlemi yok; sağlayıcı seçimi ve sandbox webhook/ödeme mutabakatı ayrı kapı. Müşteri self-service paket değişimi yerine talep akışı kullanıyor.
5. Native CI ve pilot kabulü yeşil olmadan ana dala ve canlıya dağıtım yok. İrlanda, SKT/PARTİ/FEFO değişmedi.

Önceki `SAAS_TURKIYE.md`, `SAAS_SCHEMA_STAGE.md`, `SAAS_MIGRATION_GATE.md` ve `SAAS_ADMIN_SECURITY.md` tasarım aşamalarının tarihsel kayıtlarıdır. Uygulanan yol ve gerçek test durumunda bu belge ile yönetici/müşteri rehberleri esas alınır.

## CI ve offline koruma takibi

İlk uzak commit `5f97298` için GitHub Actions #52522035205: native PostgreSQL tam entegrasyon **214 geçti / 2 koşullu atlandı**, migration compatibility 1/1, fiziksel hedef/reset 4/4, kaynak/geri yüklenen veri digest eşitliği ve 30 günlük retention geçti. Mevcut offline Chromium grubu başarılı. Yeni Super Admin E2E, yanlış TOTP'nin gerçekten reddedildiğini gördü; iki erişilebilirlik alert'i nedeniyle Playwright strict locator hata verdi (Next route announcer + form uyarısı). Form uyarısına özel selector ile düzeltildi. Platform ve müşteri tarayıcı testleri artık bağımsız CI matrix işleri; tamamlanmadan başarı iddia edilmez.

Ek offline pilot: sunucunun karar motorundaki kesin ücretli/deneme/ek süre bitişi yerel kasa kataloğuna aktarılır. Süre dolduğunda veya yerel saat geriye alınmış görünüyorsa yeni offline satış bloke edilir; önceden kaydedilmiş aynı işlem iadesi/kuyruğu korunur. Sunucudan açık ticari 403 gelirse aynı kullanıcı/cihaz/mağazanın yerel yeni satış penceresi sonlandırılır; doğrulanmış sonraki katalogla tekrar hazırlanabilir. **Bu yalnızca kullanıcı deneyimi güvenlik ağıdır:** tarayıcı verisi/saat güvenilir yetkilendirme delili değildir ve eski hazırlıklar yeni rollout alanını taşımayabilir. Sunucu sync anında gerçek ticari durumu tekrar kontrol eder. Süre bitiminden önce yapılmış satışların süre bitiminden sonra otomatik kabulü için güvenilir imzalı lease/enrollment ve denetimli mutabakat kapısı açık kalır.

Ek yerel doğrulama: **604/604 birim**, tekrar Turbopack build (74 manifest, özel iz yok), type ve lint geçti. Offline browser senaryosu artık bitiş, 403, stok ve kuyruk korunumu ve yenileme doğrulamalarını da içerir; yeni CI sonucu bekleniyor.

İkinci uzak commit `6fcd0dc`, Actions #52522893960: **Super Admin 1/1**, **müşteri merkezi / kamusal katalog 2/2**, **offline Chromium 16/16** geçti. Admin doğrulamasında 320/390/1440 piksel taşma, MFA, yayınlanan fiyat, trial, ödeme ve ters kayıt, logout/iptal; müşteri doğrulamasında tenant kapsamı, rol, ödeme geçmişi, en yeni fiyat, 320/390/768/1440 px, koyu görünüm ve varsayılan kapalı platform kontrol edildi. Offlineda yeni bitiş/403/yenileme senaryosu geçti.

Ek ticari sınır: geleceğe yönelik Akıllı Asistan hesaplanması (doğrudan sayfa ve Intelligence sekmesi) `SMART_ASSISTANT`, gelişmiş işletme analizi `REPORTS` modülü gerektirir. Geçmiş standart finansal raporlar ve mevcut kayıtların erişimi korunur. Ayrı customer CI'da enforcement yalnız sentetik veritabanı üzerinde açılarak doğrudan URL bypass denemeleri sınanır; üretim varsayılanı değişmedi. Görsel inceleme için yalnız sentetik başarılı sayfaların ekran görüntüleri CI artifact olarak saklanır. Son yerel unit 604/604 ve üretim derlemesi geçti; yeni native tarayıcı sonucu yayın kapısıdır.

## Son kullanıcı kararı: ücretsiz ilk sürüm

Ücretli model şu anda yayına alınmayacak. **[Ücretsiz-first çalışma ve doğrulama](SAAS_FREE_FIRST.md)** güncel karardır. Hesaplar mevcut RBAC ve güvenlik kuralları dahilinde ücretsiz, süre/kota olmaksızın kullanılır; yeni ücretli satış ve otomatik abonelik denetimi serviste kapalı. Eski ödeme kayıtları korunur. Otomatik ödeme entegrasyonu artık bu sürümün engeli değildir.
