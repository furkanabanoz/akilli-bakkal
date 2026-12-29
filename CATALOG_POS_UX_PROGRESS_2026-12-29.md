# Katalog, kartlı ödeme, fiyat ve müşteri ekstresi — 29 Aralık 2026

Kapsam: Türkiye, mevcut Akıllı Bakkal iş akışları. Taban yerel SaaS tamamlanma dalı `e96f0b0`; canlı GitHub dalı `akilli-bakkal-son-surum` gözlenen HEAD `09f2e7b898e9c18bce9a0214042735956f31927e`. İki dal aynı commit değildir. Canlıya aktarım öncesi uzlaştırma zorunlu.

## Uygulananlar
- Intelligence Center → Akıllı İşletme Merkezi; Ürün Kataloğu ana menüsü altında kategori ve bağlı işlemler.
- Kategoriye tıklanınca ürünler, yeni ürün ve aktarım kategorisi; tam aktif ürün etiketi listesi, arama, sayfalama, A4/termal, adet, son fiyat değişimleri ve tam fiyat işlemi kapsamından etiket oluşturma.
- Bütün aktif ürünler için açık kapsam onaylı 20.000 ürün tavanlı fiyat önizlemesi; kategori/tedarikçi/seçili ürünler/fiyat aralığı; yüzde/sabit TL/hedef brüt marj. Decimal, satır revizyonu ve fiyat CAS, seri işlem, mağaza kapsamı, geçmiş/denetim kaydı.
- CSV/XLSX/JSON/TSV/TXT/yapıştırma; başlıksız barkod-adı listeleri, sürükle-bırak, hata onarımı/atlama ve önizleme. Mevcut güvenli aktarım şeması dışındaki alanlar yazılmaz; bilinmeyen fiyat/KDV uydurulmaz.
- Tek müşteri ekstresinde tarihsel satış/iade ürün detayları, özet/ürün-miktar/ürün-fiyat CSV ve yazdırma/PDF. Muhasebe kayıtları ve müşteri bakiyesi değişmedi.
- Harici banka POS ayarları, rol/mağaza bazlı yeni konfigürasyon tablosu ve denetim izi. Simülasyon yerine kasiyerin harici POS'ta başarılı tahsilatı kaydetmesi; otomatik banka çekimi yok. Sağlayıcı adaptörünün temel sözleşmesi tanımlı.

## Açık işler / yayın engelleri
- Gerçek banka cihazı, sağlayıcı protokolü, sertifikasyon/kimlik bilgileri ve bankaya özel otomatik ödeme, bağlantı testi, iptal/iade doğrulaması henüz yok. Manuel kayıt doğrudan banka onayı değildir.
- Marka veri modeli, zamanlanmış fiyat değişikliği, otomatik toplu geri alma; aktarımda alım fiyatı/stok muhasebe hareketleri ve daha geniş alan eşlemesi henüz yok. Etiket seçimi sayfa bazlı.
- Gerçek PostgreSQL ve hedefli tarayıcı senaryoları mevcut ortamda doğrulanamadı: `initdb` ENOENT. PGlite smoke gerçek PostgreSQL kabulü değildir.
- Canlı yedekleme, migration provası, branche uzlaştırma ve yayın sonrası doğrulama tamamlanmadan ana dala push/deploy yok. Yeni migration sadece hazırlandı.

## Doğrulamalar
- Prisma generate ve validate başarılı (dummy loopback bağlantı dizgesi; canlı bağlantı yok).
- TypeScript ve değişen TS/TSX hedefli ESLint başarılı.
- Birim: 74 dosya, 620/620 test.
- Turbopack üretim derlemesi iki turda başarılı; son özel dosya trace kontrolü 75 manifestte temiz.
- Yeni POS migration SQL'i izole bellek-içi PGlite üzerinde RLS ve cascade smoke başarılı.
- Fiyat, müşteri, katalog, POS ve erişim için entegrasyon/E2E testleri güncellendi; gerçek PG/E2E kapısı açık.

Üretilen Prisma Client dosyaları yerelde güncellendi; kaynak commit yalnızca şema, migration, uygulama ve testleri içerir. Build/CI mevcut proje kuralıyla client üretir.

## Ana dal uyarlaması
- Ana dalın gerçek 09f2e7b commit'i eksiksiz fetch edilerek geliştirme cherry-pick ile taşındı. Yereldeki yayımlanmamış SaaS kodu dahil edilmedi.
- Yayımlanmamış kart konfigürasyon migration'ı ana dal paketinden çıkarıldı; mağaza kapsamlı mevcut AuditEvent üzerinde güvenli manuel konfigürasyon snapshot'ı kullanılıyor. Bu değişiklik canlı şema değişikliği gerektirmez.
- Gerçek otomatik banka entegrasyonu henüz etkin değil.
- Ana dal paketinde TypeScript, hedefli ESLint, 67 birim dosyasında 588 test, Turbopack build ve 70 manifest özel dosya kontrolü başarılı.
- İzole gerçek PostgreSQL 18.3 üzerinde ana dalın tüm mevcut migration'ları uygulandı ve 203 entegrasyon testi geçti, 2 atlandı, 0 hata. Canlı bağlantı kullanılmadı.
- Tarayıcı 3 hedefli senaryoda Chromium çalıştırılmadan altyapı hatası (binary yok); tarayıcı kabulü açık.
- Canlı veritabanına migration uygulanmaz; şema ve migration dosyaları 09f2e7b ile aynıdır. Rollback gerektiğinde yeni commit normal revert ile geri alınabilir.
