# Akıllı Bakkal — yazılım engelleri denetimi

Başlangıç: `26dc189`. **Üretim onayı yok.** Tüm veritabanı işlemleri yerel, geçici PostgreSQL üzerinde yapıldı. Canlı Supabase'e erişilmedi; canlı reset, migration, aktivasyon, push ve deployment yapılmadı.

| Durum | Kök neden ve sonuç | Kanıt / kalan risk |
|---|---|---|
| Dönem kilidi: uygulandı | Mağaza bazlı, tek yönlü kapanış sınırı eklendi. OWNER biten İstanbul gününü onaylar. Dönem kapanışı ve fiş yazarı aynı transaction kilidini kullanır. PostgreSQL tetikleyicisi alternatif yazarlardan gelen kapalı tarihli yevmiye kayıtlarını da engeller. | [Kapanış işlemi](src/app/(workspace)/accounting/actions.ts), [migration](prisma/migrations/20261220010000_accounting_period_cutoff/migration.sql), [entegrasyon testi](tests/integration/commerce.integration.test.ts). Kapalı günün son milisaniyesi reddedildi, ilk açık an kabul edildi. Kapalı tarihli alışta fatura, stok ve tedarikçi hareketi oluşmadı. |
| Hareketli cari devir: uygulandı, pozitif aralık | Önceki sürüm operasyonel hareket varsa düzeltmeyi engelliyordu. Aktif modda eski devir ile normal hareketler ayrı toplanıyor. Güncel bakiye bunlarla mutabık değilse işlem reddediliyor. Düzeltme yalnızca devir farkını güncel tarihli yeni fiş, cari hareket ve audit olayı olarak kaydediyor. | [Cari devir servisi](src/lib/accounting/party-opening.ts), [mutabakat testi](tests/integration/commerce.integration.test.ts). Veresiye satış ve alış hareketleri korundu; eski fişlerin içeriği değişmedi. |
| Negatif devir ve iki taraflı avans: açık | Mevcut satış, alış, tahsilat, ödeme, iade ve mutabakat yolları bakiyeyi 120/320 kontrol hesapları olarak yorumluyor. Negatifi yalnızca CSV doğrulamasından geçirmek, avansı alacak/borçtan ayırmaz ve mahsup sonrası bilanço yanlış kalır. | Negatif doğrulama gevşetilmedi. Ayrı avans kontrol hesapları, yön değişiminde mahsup/ters kayıt, iade ve hem cari hem bilanço mutabakatı birlikte tamamlanmalı. |
| Güvenlik matrisi: kısmi | Mevcut [erişim envanteri](RELEASE_ACCESS_INVENTORY.md) yeni kapanış işlemiyle güncellendi. | Kapanış için geçerli OWNER, MANAGER ve CASHIER reddi, oturumsuz/geçersiz oturum, manipüle tarih, gönderilen başka mağaza kimliğinin etkisizliği ve eşzamanlı tekrar doğrulandı. Envanterdeki bütün işlemlerin her kombinasyonu yeniden doğrulanmadı. |
| ESLint: temizlendi | Dashboard artık tüketilmeyen kasa toplamı, banka/gelir-gider ve stok maliyeti sorgularını çalıştırmıyor. Kullanılmayan değişken ve ikon kaldırıldı. Offline sayfası aynı statik ikonu optimizasyon isteği yapmadan kullanıyor. | [Dashboard](src/app/(workspace)/page.tsx), [offline giriş](src/app/offline/page.tsx). |
| Emekli WebAuthn/PIN: mevcut durum korundu | Eski onboarding akışına bağlı Playwright testi önceki sürümde zaten atlanıyordu. | [Atlanan eski senaryo](tests/e2e/shared-offline.spec.ts). Desteklenen çevrimdışı yeniden başlatma ve kapsam testleri ayrı çalıştırıldı. |

## 20.000 ürünlü çoklu kasa

[Playwright testi](tests/e2e/performance-browser.spec.ts) ayrı oturum çerezleri ve ayrı kullanıcılarla 1, 2, 5 ve 10 Chromium bağlamı açtı. Her son stok yarışında bir nakit satış gerçekleşti; diğer kasalar stok reddi gösterdi. Kazanan satış başına tek stok, kasa ve muhasebe hareketi doğrulandı. Sonrasında üç ayrı bağlamdan simüle kart, karma ve veresiye satışları birlikte geçti; stok, kasa hareketi sayısı, 12,50 TL cari bakiye ve dengeli fişler doğrulandı. İlk koşuda Playwright çoklu iz kapatırken ZIP hatası verdi; bağlamlar sırayla kapatıldığında iki test de geçti.

| Bağlam / çağrı sayısı | Tarayıcı tıklama → sonuç, P50/P95/P99 ms | HTTP ilk bayt, P50/P95/P99 ms | Doğrudan action, P50/P95/P99 ms |
|---:|---|---|---|
| 1 | 1501 / 1501 / 1501 | 31,90 / 31,90 / 31,90 | 10,17 / 14,43 / 14,43 |
| 2 | 1508 / 4008 / 4008 | 10,03 / 45,93 / 45,93 | 11,62 / 23,95 / 26,15 |
| 5 | 1843 / 5037 / 5037 | 53,45 / 246,13 / 246,13 | 17,08 / 23,64 / 26,44 |
| 10 | 4614 / 10759 / 10759 | 9,46 / 82,20 / 82,20 | 24,98 / 39,61 / 57,16 |

Tarayıcı koşusunda her seviyede bir dalga var; üst yüzdelikler çoğu seviyede en yavaş örnektir. Tarayıcı ve action süreleri aynı isteklerin bölümleri değildir. Aynı makinede çoklu bağlamın 10,8 saniyeye çıkan kullanıcı gecikmesi üretim SLA'sı değildir, fakat yeni yük testi gerektiren bir bulgudur. Paralel iade, gerçek bağlantı kesintisi ve yeniden başlatma sonrası 10 bağlamlı offline senkronizasyon bu testin parçası değildir; desteklenen offline Chromium ve iki cihazlı PostgreSQL yarış testleri ayrı kanıtlardır.

## Doğrulama

- 39 birim, 66 PostgreSQL entegrasyonu, 1 migration uyumluluk, 6 işlevsel/görsel E2E, 2 büyük veri Playwright ve 16 offline Chromium geçti. Eski WebAuthn/PIN testi atlandı. 430 boyut/rota/tema taşma kontrolü ve 172 axe taraması geçti.
- TypeScript, Prisma validation, ESLint (0 hata, 0 uyarı) ve production build geçti. Mevcut PostgreSQL sürücü ve Turbopack izleme uyarıları kaldırılmadı.
- 43 migration yerel ortamda doğrulandı. Şifreli yedekten 48 public tablo geri yüklendi, 47 iş tablosunun migration sonrası değişmediği ve 30 günlük arşiv rotasyonu doğrulandı.
- `d0ffdb1`: dönem kilidi ve cari devir düzeltmesi. `2696c51`: uyarılar ve kullanılmayan dashboard sorguları. `47d7cde`: bağımsız kasa bağlamları ve ödeme mutabakatı.

## Canlı kabul

Katılımsız üretim zamanlayıcısı ve alarm teslimi, fiziksel fiş yazıcı/HID/çekmece ve gerçek kart terminali [manuel kabul listesinde](MANUAL_ACCEPTANCE_CHECKLIST.md). Kapanış migration'ı yalnızca izole ortamda uygulandı. Onaylı geçişte önce doğrulanmış şifreli yedek alınmalı, bekleyen cihaz kuyrukları ve tarihli faturalar mutabık kılınmalı. Üretimde bu sürümü geri alırken kilitli kayıtları açan bir şema geri dönüşü yapılmamalı; [geçiş listesi](PRODUCTION_DEPLOYMENT_CHECKLIST.md) geçerlidir.
