# POS hızlı kullanım — sonuç

## Uygulananlar

- Mağaza favorileri: sıralı liste, yetkili kullanıcı düzenlemesi, kompakt açılır/kapanır panel, tek tıklama ve yerel katalog desteği.
- Barkodsuz filtre; mevcut kategoriler korunarak adet ürün ekleme ve KG/GRAM/LITER/METER için miktar penceresi.
- Decimal tabanlı dinamik nakit önerileri, tam tutar, eksik nakit ve para üstü göstergesi. Çoklu ödemenin yalnızca nakit payı dikkate alınır.
- Son ekleme miktarını geri alma; mevcut miktar kontrolleri korunarak sepet içi arama, toplam/farklı ürün sayısı, temizleme onayı, kısa vurgu ve isteğe bağlı ses.
- Müşteri borç göstergesi: güncel online bakiye veya son katalog bakiyesi + bekleyen veresiye satışları. Offline değer tahmini olarak etiketlenir. Eski katalogda bakiye yoksa sıfır varsayılmaz.
- Online hızlı tahsilat: mevcut `recordCustomerPayment` transaction'ı kullanılır. Mevcut yetki OWNER/MANAGER olarak kalır. Yeni satış oluşturulmaz, sepet temizlenmez. Belirsiz tahsilat aynı anahtarla doğrulanmak üzere ayrı IndexedDB kaydında korunur; offline tahsilat kuyruğu oluşturulmaz.
- Cihaz ve offline erişim menüleri kaldırıldı; eski kök sayfalar satışa yönlenir. PIN hazırlama/eşleştirme bileşenleri kaldırıldı. Eski şifreli satış kuyruğunu aktarabilen uyumluluk kodu ve geçmiş kayıt incelemesi korunur.

## Dosyalar

- [POS ekranı](src/app/(workspace)/sales/pos-terminal.tsx), [satış sayfası](src/app/(workspace)/sales/page.tsx).
- [Favori paneli](src/app/(workspace)/sales/pos-favorites-panel.tsx), [borç göstergesi](src/app/(workspace)/sales/pos-customer-debt.tsx), [tahsilat penceresi](src/app/(workspace)/sales/pos-collection.tsx), [sunucu işlemleri](src/app/(workspace)/sales/pos-tools-actions.ts).
- [Nakit hesapları](src/lib/pos-cash.ts), [mağaza favorileri okuma](src/lib/pos-favorites.ts).
- [IndexedDB](src/lib/offline/db.ts), [katalog](src/lib/offline/catalog.ts), [katalog tipleri](src/lib/offline/catalog-types.ts), [sepet tipleri](src/lib/offline/sale-drafts.ts). IndexedDB v10 eklemelidir; eski mağazalar/tablolar/işlemler silinmez.
- [Müşteri arama API](src/app/api/customers/search/route.ts), [offline katalog API](src/app/api/offline/catalog/route.ts).
- [Navigasyon](src/components/app-shell.tsx), [eski cihaz sayfası](src/app/(workspace)/pos-devices/page.tsx), [eski erişim sayfası](src/app/(workspace)/offline-setup/page.tsx), [eski geçmiş bağlantısı](src/app/(workspace)/pos-devices/history/page.tsx), [eski offline yönlendirme](src/app/pos-offline/page.tsx), [service worker](public/sw.js).
- Kaldırılan kaynaklar: `src/app/(workspace)/pos-devices/prepare.tsx`, `src/app/(workspace)/pos-devices/enrollment.ts`. Düzenleme öncesi kopyalar Temp altında alındı. Veritabanı tabloları veya IndexedDB kuyruğu silinmedi.
- [Prisma şeması](prisma/schema.prisma), [favori migration'ı](prisma/migrations/20261218020000_add_pos_favorites/migration.sql), [üretilen Prisma Client](src/generated/prisma/).
- [Nakit testleri](tests/unit/pos-cash.test.ts), [hedefli POS arayüz testi](tests/offline/pos-modes.spec.ts), [finansal entegrasyon testleri](tests/integration/commerce.integration.test.ts).

## Son kontroller

- TypeScript ve değişen kaynakların hedefli ESLint kontrolü başarılı.
- Prisma generate ve validate başarılı.
- Birim testleri: 5 başarılı.
- Hedefli offline/arayüz/katalog/kuyruk testleri: 7 başarılı.
- İzole PostgreSQL finansal testleri: 6 başarılı; diğer 31 test filtreyle çalıştırılmadı.
- Tahsilat tekrarında tek cari/kasa/muhasebe kaydı; borç/alacak 5 TL/5 TL dengesi doğrulandı. Mağaza ve rol sınırları doğrulandı.
- Tam E2E paketi veya gerçek veritabanında test satışı çalıştırılmadı. Fiziksel ses donanımı, gerçek elektrik kesintisi ve mobil cihaz üzerinde manuel kabul yapılmadı.

## Bekleyen migration ve sınırlar

`20261218020000_add_pos_favorites` yalnızca izole test veritabanına uygulandı. Yeni `PosFavoriteSet` tablosu mağaza kimliği, sıralı ürün kimlikleri ve güncelleme zamanından oluşur; mevcut tablolardaki finansal satırları değiştirmez. Üretime uygulama için açık onay gerekir. Önceki migration geçmişi/baseline koşulları hâlâ ayrıca sağlanmalıdır; körlemesine migrate deploy önerilmez.

Üretimde tablo yoksa normal satış sayfası çalışmaya devam eder, ancak mağaza favorilerini sunucuya kaydetme devreye girmez; panel migration uyarısı verir. Önceden hazırlanmış yerel favoriler offline okunabilir.

Mevcut müşteri modelinde borç limiti alanı bulunmuyor; yeni bir limit veya finansal kural eklenmedi. Offline tahmin yalnızca bilinen katalog ve yerel satışları kapsar; başka cihazlardaki henüz aktarılmamış hareketleri bilemez.

Bu çalışma açık POS ekranının offline devamını korur. Service worker artık eski PIN uygulamasına otomatik yönlendirmez; internetsiz yeni belge açılışında kişisel veri içermeyen bağlantı sayfası gösterir. Kapalı tarayıcıdan tam offline POS ilk açılışı bu aşamada tamamlanmış kabul edilmemelidir. Eski IndexedDB kayıtları bu durumda da korunur.
