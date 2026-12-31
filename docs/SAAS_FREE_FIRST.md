# Akıllı Bakkal — Türkiye ücretsiz erişim (29.12.2026)

Kullanıcının kararı: Akıllı Bakkal şimdilik ücretsiz olarak kullanılacak; insanların yararlanması önceliklidir. Ücretli üyeliğe geçiş veya otomatik kart çekimi şu anda geliştirme/yayın hedefi değildir.

## Varsayılan çalışma

- `SAAS_BILLING_ENABLED=false` (tanımsızsa da kapalı): bütün doğrulanmış işletmeler, mevcut rol/tenant güvenlik sınırları içinde ücretsiz erişir; deneme bitişi ve ticari paket kotası uygulanmaz. Ücretli yayın, trial oluşturma, ücretli aktivasyon ve yeni banka tahsilatı servis seviyesinde kapalıdır.
- `SAAS_ENFORCE_SUBSCRIPTIONS=false`: ücretli denetim kapalıdır. Yanlışlıkla true yapılsa bile ödeme özelliği ayrıca açık değilse kısıtlama uygulanmaz. Eski askıdaki veya süresi bitmiş kayıtlar da ücretsiz kullanımda erişimi kesmez.
- `/tanitim`: dürüst ₺0 ve ücretsiz erişim bilgisi. Geçmişte yayınlanmış bir ücretli fiyat olsa bile gösterilmez; kart/IBAN/ödeme talep edilmez. Kayıt sayfasına yönlendirir.
- `/subscription`: OWNER ücretsiz tam erişim, modüller, önceki makbuzlar (varsa), destek. Ücretli dönem veya yenileme talebi/IBAN gösterilmez. Hesap açılmasıyla ücretli abonelik başlamaz.
- `/platform`: varsayılan kapalı, ayrı yetkili MFA ile açılır. Ücretsiz erişimli işletmeler görülür; gelecek için taslak paket ve fiyat hazırlanabilir ancak yayın/deneme/tahsilat düğmeleri gizli veya devre dışı. Geçmiş ödemelerin ters kayıtları korunur.
- Mağaza POS'ta nakit/kart tahsilatı gibi **müşterinin kendi işletmesinin işlemleri** çalışmaya devam eder. Platform abonelik ödemesi ile karıştırılmamalıdır.
- Ücretsiz kullanım bir ticari paket süresinin veya fiyat kaydının 0 TL'ye zorlanması değildir; şeffaf ayrı çalışma modudur. Gerekli işletme rolü, e-posta doğrulaması, finansal güvenlik, tenant izolasyonu ve teknik limitler değişmez.

Ücretsiz son kullanıcı erişimi hosting, veritabanı, e-posta veya alan adı giderlerinin sıfır olduğunu garanti etmez. Üretim sistemi için güvenilir kayıt/doğrulama e-postası, yedekleme, gizlilik ve işletim kontrolleri gereklidir. Gerçek merchant/ödeme sağlayıcısı yok; bu aşamada gerekli de değildir. Üretim env yalnız yetkili işletim sırasında düzenlenir; bu değişiklikte canlı ortam değiştirilmedi.

## Gelecekte ücretli modele dönmek

Kullanıcının ayrıca açık kararı, fiyat/vergisel belge/sözleşme koşulları, test ve pilot, izinli ödeme yapılandırması, offline mutabakat ve kontrollü geçiş olmadan `SAAS_BILLING_ENABLED=true` açılmamalıdır. Enforcement ayrı bir bayraktır; ücretsiz mevcut kullanıcılar sonradan kendiliğinden ücretli döneme geçirilmez. Eski gerçek bir ödeme makbuzu silinmez. Kart sağlayıcısı entegre değildir ve kart verisi alınmaz.

## Doğrulama

Yerelde 605/605 birim; 16/16 SaaS entegrasyon (ücretsiz modda yanlışlıkla enforcement true, eski askıdaki mağaza, kota, ücretli yayın/deneme/ödeme reddi, önceki makbuz tersleme); 59 migration deploy/status ve diff sıfır; üretim build 74 manifest doğrulaması. Native CI matrix paid/free admin ve customer senaryolarını ayrı ayrı çalıştırır; free müşteri testinde yanlış enforcement=true bile ücretsiz erişimin korunduğu ve ücretli katalog saklandığı kontrol edilir.

Önceki ücretli pilotun yerel/native test kanıtı `docs/SAAS_DELIVERY_2026-12-29.md` içinde tarihsel olarak saklanır. Ücretsiz mod bu belgedeki yeni ticari karar ile onu tamamlar ve mevcut rollout kararının yerine geçer.

## İşletme sahibinin ilk kurulum rehberi

Ücretsiz modda `/subscription` ekranında yalnız doğrulanmış OWNER, kendi mağazasının dört temel kullanım göstergesini görür: doğrulanmış hesap, pozitif satış fiyatlı aktif ürün, daha önce açılmış kasa oturumu, iptal edilmemiş gerçek satış kaydı. İlk satıştan önce pozitif stoklu ürün bulunmuyorsa stok kontrolü önerilir; daha sonra stok azalması geçmiş kasa/satış adımlarını sıfırlamaz. Muhasebe durumu ayrı gösterilir; otomatik aktivasyon, sahte satış, test tahsilatı, abonelik veya ücret oluşturulmaz. Gösterge zorunlu erişim koşulu değildir. Mevcut ürün/kasa/satış/muhasebe ekranlarına bağlantı sağlar. Yeni şema veya sunucu yazma yolu yoktur.
