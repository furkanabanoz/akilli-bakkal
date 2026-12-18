# Paylaşılan POS — uygulama ve doğrulama raporu

## Durum

Kişisel doğrulayıcı, PIN ile şifrelenmiş offline profil, imzalı satış aktarımı ve yönetici inceleme akışı uygulandı. Otomatik kontroller aşağıdadır. Fiziksel güvenlik anahtarı kabul testi ve mevcut genel lint hataları tamamlanmadan üretime hazır kabul edilmemelidir.

## Güvenlik ve veri bütünlüğü

- Online kullanıcı adı/şifre girişi ve normal `completeSale` akışı korunur. Online Nakit, Kart, Veresiye ve Çoklu ödeme kısıtlanmaz. Desteklenmeyen doğrulayıcı yalnızca offline hazırlığı engeller.
- İlk cihaz eşlemesini yönetici yapar. Sunucu kullanıcı, mağaza, cihaz ve personel atamasını doğrular. Offline yetki en fazla 8 saattir.
- Kişisel harici WebAuthn doğrulayıcısı kullanıcı doğrulaması ve PRF desteği gerektirir. PIN tek başına yeterli değildir. PIN sunucuya gönderilmez/açık metin saklanmaz; kişisel anahtar ve katalog PRF + PBKDF2 ile türetilen anahtarla AES-GCM kullanılarak korunur.
- PIN denemesi IndexedDB transaction ile ayrılır: ilk denemelerde kısa bekleme, beş yanlış denemeden sonra 15 dakika, on yanlış denemeden sonra online yeniden hazırlama gerekir. Yerel sayaçlar kötü niyetli cihaz sahibine karşı değiştirilemez donanım sayacı değildir; donanımsal kullanıcı doğrulaması ayrıca zorunludur.
- Her yeni offline satışta imzalı yetki, süre, kullanıcı/mağaza/cihaz kapsamı, aktif personel tokenı, kasa, fiyat anlık görüntüsü ve stok rezervasyonu kontrol edilir. Offline yalnızca Nakit/Veresiye kullanılabilir. Finansal hesaplar Decimal tabanlıdır.
- Satış kişisel anahtarla imzalanır ve sunucuya özel şifrelenir. B, A'nın imzalı satışını değiştiremez; yalnızca opak zarfı taşıyabilir. Sunucu A'nın kimliğini imzalı yetkiden çıkarır, B'nin oturumuna atamaz.
- Sekmeler IndexedDB sahiplenmesi, süreli lease ve deneme sürümüyle koordine edilir. Sunucu idempotency ve mevcut finansal transaction üzerinden son güvenceyi sağlar; kaybolan yanıt aynı işlem kimliğiyle tekrar doğrulanır.
- Yeniden bağlantıda imzalı cihaz/personel iptal durumu alınır. Süresi dolmuş veya iptal edilmiş yetkiyle gönderilen kayıt silinmez; incelemeye alınır. Bağlantı yokken uzaktan iptal anında öğrenilemez; süre sınırı bu riski sınırlar.
- Personel değişiminde bellek, sepet, müşteri seçimi ve aktif token temizlenir. Bekleyen/eskiden kalmış kuyruk kayıtları silinmez. Yeni tablo ve IndexedDB sürümleri eklemelidir.
- Service worker yalnızca anonim statik offline kabuğu saklar; kullanıcıya özel HTML/RSC/API yanıtlarını saklamaz. Tarayıcı yeniden açıldığında Next.js çalışma zamanına ihtiyaç duymadan kişisel kilit ekranı açılır.
- Yönetici geçmişinde personel, cihaz, tarih, ürün/miktar ve durum gösterilir. İnceleme kararları açıklama ve audit kaydıyla tutulur. Yeniden deneme özgün imza/yetki/stok/fiyat/kasa kontrollerini atlamaz; ret finansal kayıt oluşturmaz ve kanıtı silmez.

## Dosyalar ve değişiklikler

Önceden mevcut kullanıcı değişiklikleri korunmuştur. Aşağıdaki liste bu güvenlik aşamasının ana dosyalarını kapsar; çalışma ağacındaki tüm eski değişikliklerin bu aşamada yapıldığı anlamına gelmez.

| Dosyalar | İşlev |
| --- | --- |
| [schema](prisma/schema.prisma), [migration](prisma/migrations/20261217010000_add_personal_offline_authorization/migration.sql), [üretilen istemci](src/generated/prisma/) | Kişisel credential ve şifreli satış alındısı; cihaz bağlama anahtarı |
| [enrollment](src/app/(workspace)/pos-devices/enrollment.ts), [prepare](src/app/(workspace)/pos-devices/prepare.tsx), [offline-setup](src/app/(workspace)/offline-setup/page.tsx) | Sunucu doğrulaması, harici anahtar kaydı, kişisel PIN ve katalog hazırlığı |
| [authorization-types](src/lib/offline/authorization-types.ts), [server-authorization](src/lib/offline/server-authorization.ts), [sale-authorization](src/lib/offline/sale-authorization.ts) | İmzalı yetki, zarf şifreleme ve transaction içi sunucu kontrolleri |
| [personal-authenticator](src/lib/offline/personal-authenticator.ts), [personal-profile](src/lib/offline/personal-profile.ts) | WebAuthn PRF, şifreli profil, deneme sınırı ve kilitleme |
| [db](src/lib/offline/db.ts), [personal-sales](src/lib/offline/personal-sales.ts), [personal-sync](src/lib/offline/personal-sync.ts), [lock-personnel](src/lib/offline/lock-personnel.ts) | Eklemeli IndexedDB, stok rezervasyonu, personel izolasyonu, kuyruk sahiplenmesi |
| [sealed-sales API](src/app/api/offline/sealed-sales/route.ts), [device-status API](src/app/api/offline/device-status/route.ts) | Doğru personel adına idempotent aktarım ve imzalı iptal senkronizasyonu |
| [sales actions](src/app/(workspace)/sales/actions.ts), [legacy API](src/app/api/offline/sales/route.ts) | Mevcut satış/muhasebe transaction'ına imzalı offline kanıt bağlama; yönetilen cihazlarda eski imzasız akışın incelemeye ayrılması |
| [terminal](src/app/pos-offline/terminal.tsx), [redirect](src/app/pos-offline/page.tsx), [entry](src/offline-entry.tsx), [HTML](public/pos-offline.html), [CSS](public/offline-pos.css), [worker](public/sw.js) | Yeniden başlatılabilen bağımsız offline POS ve kişisel geçmiş |
| [background sync](src/components/personal-offline-sync.tsx), [layout](src/app/layout.tsx) | Online sayfalarda da önceki personelin opak kuyruğunun aktarımı |
| [POS](src/app/(workspace)/sales/pos-terminal.tsx), [sales page](src/app/(workspace)/sales/page.tsx), [login](src/app/login/login-form.tsx), [logout](src/components/logout-button.tsx), [navigation](src/components/app-shell.tsx) | Personel değişiminde kilitleme; online/offline ekran ayrımı ve erişim bağlantısı |
| [device page](src/app/(workspace)/pos-devices/page.tsx), [history](src/app/(workspace)/pos-devices/history/page.tsx), [review action](src/app/(workspace)/pos-devices/history/actions.ts) | Gerçek bağlantı/işlem zamanları, geçmiş ve yetkili inceleme |
| [build script](scripts/build-offline-pos.mjs), [package](package.json), [lock](pnpm-lock.yaml), [Playwright](playwright.config.ts), [eslint](eslint.config.mjs), [gitignore](.gitignore), [environment example](.env.example) | WebAuthn bağımlılığı, statik offline paket üretimi ve üretim anahtarı yapılandırması |
| [integration](tests/integration/commerce.integration.test.ts), [shared E2E](tests/e2e/shared-offline.spec.ts), [profile tests](tests/offline/personal-profile.spec.ts), [browser fixture](tests/offline/browser-entry.ts) | Güvenlik, finansal idempotency, PIN/expiry ve tarayıcı yeniden başlatma testleri |

## Test sonuçları

| Kontrol | Sonuç |
| --- | --- |
| `npx tsc --noEmit` | Başarılı |
| Prisma schema validation | Başarılı |
| `npm run test:integration` | Migration uyumluluğu: 1 başarılı; ana entegrasyon: 35 başarılı. İki ayrı aşamanın toplamında 36 test doğrulandı. Aşamalara ait filtreli skip çıktıları vardır. |
| `npm run test:e2e` — izole uygulama/DB | 4/4 başarılı |
| Offline Playwright paketi | 12/12 başarılı |
| Yeni güvenlik kaynaklarının ESLint kontrolü | Başarılı |
| `npm run lint -- --quiet` | Başarısız: önceki çalışma ağacında bulunan 22 hata; aşağıda ayrılmıştır. |
| `git diff --check` | Başarılı |

E2E ana senaryosu: A/B ayrı online hazırlık → A offline satış → gerçek kalıcı tarayıcı profili kapatma/yeniden başlatma → B kendi PIN'iyle boş sepet ve kişisel veri izolasyonu → iki sekmede yeniden bağlantı → sunucuda satış kaydedildikten sonra ilk yanıtın kaybolması → aynı kimlikle tekrar → tek satış ve A'nın kullanıcı kimliği → yönetici geçmişi.

Entegrasyon ek kapsamı: imza/zarf müdahalesi, eşzamanlı mükerrer gönderim, tek finansal kayıt, eski fiyat/kasa/stock kontrolleri, yetki süresi, personel/cihaz iptali, imzalı durum sorgusu ve yönetici ret kaydı. Tarayıcı testleri PIN bekleme/kilit, değiştirilmiş profil metadata'sı ve eski kuyruğun korunmasını da kontrol eder.

### Mevcut lint borcu — yeni güvenlik hataları değildir

- [purchase-form](src/app/(workspace)/purchases/purchase-form.tsx): effect içinde setState, 1 hata.
- [urun-ara](src/app/urun-ara/page.tsx): any ve kaçırılmamış apostrof, 2 hata.
- [use-offline-catalog](src/lib/offline/use-offline-catalog.ts): effect içinde setState, 1 hata.
- [catalog test](tests/offline/catalog.spec.ts), [local-sales test](tests/offline/local-sales.spec.ts), [storage test](tests/offline/storage.spec.ts): mevcut explicit-any kullanımları, 18 hata.

Bu kapsam dışı dosyalar yalnızca lint sonucunu yeşile çevirmek için yeniden düzenlenmedi.

## Migration ve üretim öncesi kalan kabul kontrolleri

- Yeni migration yalnızca izole test veritabanlarında uygulandı. Üretime uygulanmadı; üretimde uygulama öncesi izin ve yedek gereklidir.
- `OFFLINE_MASTER_SECRET` üretimde en az 32 karakterlik bağımsız, güçlü, tüm sunucu örneklerinde aynı ve yedeklenen bir sır olmalıdır. Kaybı/değişmesi bekleyen şifreli satışların açılmasını engeller. Örnek dosyada gerçek sır yoktur.
- Gerçek HTTPS alan adı + hedef tarayıcı + PRF destekli kişisel fiziksel anahtarla A/B kabul testi yapılmalıdır. Sanal Chromium doğrulayıcısı yeniden başlatmada PRF sırrını dışa aktaramadığından E2E altyapısı fiziksel anahtarın kalıcı durumunu test sürecinde temsil eder; uygulamanın doğrulaması gevşetilmemiştir. Bu test gerçek donanım uyumluluğu kanıtı değildir.
- İşletim sistemi/uygulama kodu üzerinde tam kontrolü olan saldırgana karşı tarayıcı depolaması değiştirilemez bir güvenlik alanı değildir. Sunucu imza, kapsam, idempotency ve güncel yetkiyi ayrıca doğrular; çevrimdışı uzaktan iptal garantisi verilmez.
- Gerçek iki fiziksel cihazın bağlantı kopması/geri gelmesi ve aynı stok için yarışması saha kabulünde tekrar edilmelidir. Merkezi stok yarış testleri fiziksel ağ/donanım testinin yerine geçmez.
- Genel lint hataları giderilmeden ve fiziksel kabul tamamlanmadan bütün kritik senaryolar üretim ortamında geçmiş kabul edilmemelidir.
