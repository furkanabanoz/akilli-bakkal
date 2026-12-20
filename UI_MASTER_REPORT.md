# Akıllı Bakkal — arayüz denetimi

**Ultimate UI/UX turu:** Sidebar, giriş ekranı, gösterge paneli ve mobil POS yüzeyleri yeniden düzenlendi. Gösterge panelindeki `[object Object]` işlem sayısı düzeltildi; gereksiz kart kaldırılınca gerçek satış grafiği daha yukarı taşındı. Açılış muhasebesine manuel/CSV cari devir ve önizleme eklendi. Görseller ve kapsam [teslim raporunda](MASTER_UIUX_DELIVERY_REPORT.md).

**Veri notu:** Mevcut veritabanındaki ticari kayıtlar geliştirme/test verisidir; arayüz ve mutabakat kanıtı izole işlem senaryolarından gelir. Yönetim reset komutu arayüze eklenmedi.

**20 Aralık tekrar denetimi:** Tema geçişindeki renk animasyonu ayrıştırıldı, cari kart ve düşük stok metinlerinin kontrastı düzeltildi, profil kontrolünün görünür adı erişilebilir ada eklendi. 43 yol × 7 genişlik × 2 tema taşma kontrolü ve 172 katı axe taraması geçti; taranan kurallarda bulgu yok. Parola/form ve POS regresyonları ayrıca çalıştırıldı. Manuel WCAG ve cihaz kabulü açık.

**Final Production Master:** Satış geçmişi ciro durum filtresi düzeltildi. 58/80 mm termal fiş yerleşimi Chromium print media'da doğrulandı; fiziksel kabul [manuel listede](MANUAL_ACCEPTANCE_CHECKLIST.md). 43 yolun 602 taşma kontrolü geçti. POS sepet kontrolü, klavye erişimi, görünür bağlantı adları ve iki parola düğmesinin dokunma hedefleri düzeltildi. 172 axe taramasında 79 kontrast bulgulu kombinasyon kaldı; bu sonuç WCAG uygunluğu değildir.

**Ultimate Master Completion, 19 Aralık:** Ürün tablosunda aktif ve azalan stok seçimleri eklendi. Klavyeyle toplu seçim, tersine çevirme ve sütun tercihinin yenilemede kalıcılığı Chromium’da doğrulandı. Diğer erişilebilirlik ve filtre maddeleri açık. [Güncel üretim hazırlığı ve açık kabul listesi](FINAL_PRODUCTION_READINESS_REPORT.md).

18 Aralık 2026 · Yerel çalışma ağacı · [İlerleme](UI_MASTER_PROGRESS.md)

## Önce ve sonra

Mavi marka değişkenleri ve farklı yoğunluktaki tablolardan yeşil işlem vurgusu, nötr yüzeyler ve sekmeli rakamlara geçildi. Dar ekranda form ve kart boşlukları azalıyor. Koyu temada açık kalan üst menü, mağaza ve barkod alanları düzeltildi. Yazdırma için yeni ekran stilleri devre dışı. Yeni UI paketi veya migration yok.

Çift POS başlığı yerine tek gezinme alanı, kompakt sepet sekmeleri ve çevrimdışı ödeme açıklaması var. Ctrl+K aramasında oklar, Enter ve Escape kullanılabilir. Rapor tarihleri, işlem özetleri ve sipariş durumları ayrıştırıldı. Harici ürün araması artık Enter ile çalışıyor ve sonuç bulunmadığını bildiriyor.

## Ekran envanteri

| Alan | İncelenen yollar |
|---|---|
| Giriş ve bağımsız ekranlar | /login, /register, /forgot-password, /reset-password, /verify-email, /offline, /urun-ara |
| Yönetim | /, /insights, /staff, /reports, /accounting, /accounting/backups, /cash, /cash/plan |
| Satış | /sales, /sales/history, /sales/history/[id], /pos-devices/history |
| Yönlendirme | /offline-setup, /pos-devices, /pos-offline → /sales; cihaz eşleştirme yok |
| Katalog | /categories, /products, /products/new, /products/import, /products/analysis, /products/labels, /products/campaigns, /products/pricing, /products/counts ve sayım ayrıntısı |
| Ürün | /products/[id] ve edit, stock, packages, supplier-prices alt yolları |
| Cari ve alış | /customers, /customers/[id], /suppliers, /suppliers/[id], /purchases, /purchases/orders |

## Değişen dosyalar ve kapsam

- src/app/globals.css, (workspace)/loading.tsx ve error.tsx: ortak odak, hareket azaltma, tema, yükleme ve kurtarma. Yerel commit bfe0e70.
- src/components/app-shell.tsx, quick-navigation.tsx: gezinme ve profil.
- src/app/(workspace) altında ana sayfa, insights, sales, products, products/[id], categories, customers ve suppliers liste/detay, purchases ve orders, accounting ve backups, cash ve plan, reports, staff sayfaları. Ayrıca pos-terminal, ürün aktarım formu, close-form ve report-dashboard. Bağımsız src/app/urun-ara/page.tsx. Diğer yollar ortak stillerden yararlanır; her biri ayrı tasarlanmadı.
- playwright.config.ts, scripts/test-procurement.mjs, tests/e2e/procurement.spec.ts, tests/integration/commerce.integration.test.ts. Önceden değişmiş dosyalar topluca commit edilmedi; test edilen sürüm yalnız commit’lerden oluşmuyor.

## Doğrulamalar

İzole PostgreSQL ve Chromium. PowerShell: `$env:UI_MATRIX='1'; node scripts/test-procurement.mjs`. Görseller geçici test-results/ui dizininde, yalnızca yapay verilerle. Tailwind yükleyicisini çalıştırmak için izole sunucu ve derleme Turbopack kullanıyor.

37 birim, 1 migration, 61 entegrasyon, 16 offline Chromium testi geçti. Satış, ödeme türleri, cari, stok, iade, kasa, rapor, mağaza ve yetki kontrolleri servis düzeyinde de sınandı. Uçtan uca senaryoda sipariş, kısmi teslim, iptal ve iade sonrası 24 TL bakiye, Excel aktarımı, bütçe, barkod ve hızlı arama doğrulandı. Testteki örnek satış ayrıntısı doğrudan eklenmiş fikstürdür, POS ödeme testi değildir.

TypeScript, ESLint --quiet, Prisma validate ve üretim derlemesi geçti (32/32). Yedekleme kodunda dinamik dosya yolları için Turbopack izleme uyarısı ve pg eşzamanlı sorgu uyarısı var. Performans kazancı ölçülmedi.

## Açık doğrulamalar

Tüm rollerde her formun hata, yetki ve başarı durumları, ekran okuyucu ve kontrast denetimi, gerçek dokunmatik cihazlar, fiziksel okuyucu/yazıcı ve her ödeme türünün uçtan uca tarayıcı senaryosu açık. WCAG 2.2 AA uygunluğu iddia edilmez. Tüm istenen KPI ve uyarılar, gelişmiş toplu ürün seçimi, sütun tercihleri, genel kaydedilmemiş değişiklik uyarısı ve her liste için sunucu tarafı filtreleme tamamlanmadı. Canlıya geçiş için [ERP kontrol listesi](ULTIMATE_MASTER_REPORT.md) geçerli.

## Tarayıcı matrisi

Chromium son tur: 43 yol (3 yönlendirme dahil) × 360, 390, 768, 1024, 1280, 1440 ve 1920 px × açık/koyu tema = 602 belge genişliği kontrolü geçti. 390 ve 1440 px için 172 ekran görüntüsü kaydedildi. Seçili görüntüler incelendi; otomatik taşma testi tüm iç kontrollerin okunabilirlik veya işlev garantisi değildir. Test kaydı db81577.

## Final Release v1.0 denetimi

Ekran bazında durum ve görsel paftalar [final sürüm raporunda](FINAL_RELEASE_REPORT.md). İlk görünüm incelemesi tüm modal ve form etkileşimlerinin denetlendiği anlamına gelmez.
