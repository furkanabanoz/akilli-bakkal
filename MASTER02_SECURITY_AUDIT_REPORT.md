# Akıllı Bakkal — Master 02 sunucu güvenlik denetimi

Başlangıç: `a58c12e`. **Tam güvenlik kabulü verilmedi.** Canlı Supabase'e erişilmedi; canlı reset, migration, aktivasyon, push ve deployment yapılmadı.

## Envanter

Otomatik [TypeScript envanteri](RELEASE_ACCESS_INVENTORY.md): **68 Server Action**, **18 Route Handler dosyası / 19 açık HTTP yöntemi**, **39 sunucu sayfası**. Önceki 67 action'a `submitPosition` eklendi. [Envanter denetleyicisi](scripts/security-inventory.mjs) doğrudan export, export takma adı ve `use server` yönergesini işler; envanter değiştiğinde kontrol hata verir. Açık yöntem ve action envanteri, bu kaynak taramasının 87/87 öğesini kapsar; bu oran dinamik güvenlik kapsamı değildir. Örtük HEAD/OPTIONS, NextAuth alt yolları ve sunucu sayfaları ayrıca ayrıştırıldı, açık yöntem sayısına ikinci kez eklenmedi. CSV/dosya iş akışları ile reset/yedekleme CLI sınırı envanterde açıklanmıştır.

## Bulgular

| Öncelik | Tespit | Düzeltme ve regresyon |
|---|---|---|
| HIGH | BarkodOku rotası oturumsuz istemcinin sunucudaki ücretli/limitli sağlayıcı erişimini kullanmasına izin veriyordu. | Doğrulanmış aktif oturum, mağaza kotası ve dış çağrı süresi sınırı. Anonim/eski oturum gerçek HTTP ile; kota ve upstream'e çağrı yapılmaması unit test ile denetlendi. |
| MEDIUM | Public fiyat araması sınırsız arama metni kabul ediyor, sağlayıcı hata ayrıntılarını ve ham ürün alanlarını aktarıyordu. | 120 karakter sınırı, ortak sağlayıcı kotası, genel hata, ekranda kullanılan alanların seçilmesi ve yalnızca beklenen HTTPS sağlayıcı bağlantıları. Her iki sağlayıcıda yeniden yönlendirme izlenmez. Gerçek harici API anahtarlarıyla test yapılmadı. |
| MEDIUM | İki cihaz rotası boyutu ancak tüm gövdeyi belleğe aldıktan sonra kontrol ediyor; normal offline ve kampanya JSON yollarında açık byte sınırı yoktu. | [Akış bazlı sınırlı JSON](src/lib/bounded-json.ts) ve dört uçta 413 yanıtı. İçerik uzunluğu yokken ve çok baytlı girdide unit testi; dört gerçek HTTP rotasında sınır testi. İmza algoritmalarına veya doğrulama sözleşmesine değişiklik yapılmadı. |
| MEDIUM | Stok sayımı dışa aktarımı boşlukla başlayan formül benzeri hücreyi korumuyordu. Sayım alt kaydı bozuk bir yabancı ürün ilişkisine sahipse CSV ve detay ekranı üst kaydın mağaza kontrolüne güveniyordu. | Hücreler ortak CSV metin korumasını kullanır; sayımın ilgili ürün, barkod ve envanter sorguları mağaza kapsamına alınır. Yerel DB’de önceden hazırlanmış uyumsuz ilişki ve CSV metin örneğiyle denetlendi. normal uygulama yolundan böyle bir ilişki oluşturulabildiği iddia edilmez. |
| LOW | Ham sağlayıcı nesnesi, bazı ORM hata ayrıntıları ve geçersiz JWT hata yığınları loga yazılıyordu. | Ham kayıt kaldırıldı; ilgili hatalarda yalnızca güvenli sınıf/kod bilgisi bırakıldı. Eski/geçersiz çerezler reddedilmeye devam eder. |

## Dinamik test kapsamı ve açık kalanlar

- [Server Action negatif matrisi](tests/integration/commerce.integration.test.ts): oturum gerektiren **63/63** işlem için anonim, iptal edilmiş, mağazası değişmiş ve pasif kimlik; 60 yetkisiz CASHIER ve 12 yetkisiz MANAGER çağrısı = **324 doğrudan ret kombinasyonu**. Oturum sağlayıcısı test fixture'ı; gerçek action, Prisma ve geçici PostgreSQL kullanıldı. Mağaza, stok, cari bakiye, satış, muhasebe, kasa, pozisyon ve audit kayıtları karşılaştırıldı. Her işlemin yetkili başarı girdisi, yabancı kimlik ve yarış kombinasyonu bu sayıya dahil değil.
- [Gerçek HTTP matrisi](tests/e2e/workspace-access.spec.ts): korumalı 13 rota üzerinde anonim 13 ve diğer beş geçersiz durum için üçer rol × 13 = **208 ret kombinasyonu**. Geçersiz ve süresi dolmuş çerez farklı testlerdir. Hesap geçişi için daha önce açılmış form, oturum iptal edildikten sonra gerçek POST ile gönderildi ve mağaza LEGACY kaldı. Ayrıca rol, yabancı ekstre, CSV ilişkisi ve gövde boyutu kontrolleri yapıldı.
- Beş public kimlik işlemi oturum reddi matrisine tabi değildir; kayıt/yeniden gönderim/parola sıfırlama ve doğrulama kendi token/rate-limit kurallarına sahiptir. NextAuth'un bütün alt yolları, genel CSRF kombinasyonları ve her yetkili action için tam mutasyon/IDOR matrisi ayrı kanıt gerektirir. RESET/restore komutları HTTP kapsamı dışındadır; izole reset entegrasyonu ve geri dönüş kuralları ayrı korunur. WebAuthn/PIN onboarding tarayıcı senaryosu önceki gibi atlandı.
- Mevcut kasa, cari, avans, mahsup, kapanış, satış, iade ve stok regresyonları çalıştırıldı. Statik taramada Prisma'nın parametreli sorguları, ekstre HTML kaçışları ve CSV metin koruması incelendi. Bu, bütün veri akışlarının SQL injection/XSS/CSRF açısından kusursuz olduğunun kanıtı değildir.
- `pnpm audit --json`: kullanılan registry denetiminde 927 bağımlılık için **0 bildirilen advisory**. SBOM dışı sistem bileşenleri, üretim ortamı, sağlayıcı hizmetleri ve henüz yayımlanmamış açıklar kapsam dışıdır. Public fiyat kotası paylaşımlıdır; egress sağlayıcısının hesap kotası ve gerçek trafik koşulu üretim kabulünde doğrulanmalıdır.
