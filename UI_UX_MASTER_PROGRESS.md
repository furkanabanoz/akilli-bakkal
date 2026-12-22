# Akıllı Bakkal — Ultimate Signature UI/UX Progress

Bu dosya aktif UI/UX görevini takip eder. Eski ERP özellikleri ve `MASTER_PROGRESS.md` içindeki backend işleri korunur; bu görev yalnızca mevcut frontend deneyimini dönüştürür. Backend, Prisma, muhasebe, yetkilendirme, stok hareketleri, offline POS ve idempotency davranışları değiştirilmez.

## Aktif kapsam ve güvenlik sınırları

- 9 faz sırası: Discovery → Foundation → Application Shell → Core Operations → Inventory → Business Operations → Finance → Intelligence and Administration → Final Polish.
- Yerel geliştirme ve izole test yapılır. GitHub push, Vercel deploy, canlı veritabanı yazımı, migration ve ücretli servis yoktur.
- Kullanıcı değişiklikleri korunur. Her UI commit'i ayrı ve geri alınabilir tutulur.
- Prisma Dev `portal "" does not exist` sorunu bağımsız teknik engel olarak izlenir; UI geliştirmesini durdurmaz.

## Faz matrisi

| Faz | Durum | Çıktı | Doğrulama |
|---|---|---|---|
| 1 — Discovery | Tamamlandı | Route/component envanteri, tasarım riskleri ve UI kapsam matrisi | Kod taraması, mevcut UI raporları |
| 2 — Foundation | Tamamlandı | Renk tokenları, yüzey/odak/tema/typography temeli | TypeScript, ESLint, light/dark browser |
| 3 — Application Shell | Tamamlandı | Sidebar, topbar, breadcrumb, mobil navigasyon, profil ve command palette yüzeyi | 390/1440 px screenshot, E2E ve token regresyonu |
| 4 — Core Operations | İlk tur tamamlandı | Dashboard ve POS ana yüzeyleri ortak tokenlara taşındı; satış geçmişi/müşteri/tedarikçi sonraki turda | İzole procurement E2E 1/1 geçti; dashboard/POS regresyonu |
| 5 — Inventory | İlk tur tamamlandı | Ürün listesi, analiz, etiket ve fiyat yüzeyleri ortak token kapsamına alındı; sayım/kampanya detayları sonraki turda | İzole Chromium 1/1 geçti; light/dark route screenshot |
| 6 — Business Operations | İlk tur tamamlandı | Satın alma, sipariş, teslim, kasa ve gider yüzeyleri ortak business token kapsamına alındı | TypeScript + hedefli E2E |
| 7 — Finance | İlk tur tamamlandı | Muhasebe, rapor ve backup yüzeyleri finance token kapsamına alındı | TypeScript + hedefli E2E |
| 8 — Intelligence and Administration | İlk tur tamamlandı | Akıllı Asistan, personel, kategori ve POS cihazı yüzeyleri admin token kapsamına alındı | TypeScript + hedefli E2E |
| 9 — Final Polish | İlk tur tamamlandı | Ortak token kapsamı, mevcut loading/error/empty/print/reduced-motion kontrolleri tarandı; son kabul turu açık | Production build geçti; geniş browser matrisi ve manuel DoD açık |

## Route ve component matrisi

| Alan | Route'lar | Ana component/özel yüzey | Durum |
|---|---|---|---|
| Kimlik ve bağımsız | `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/offline`, `/urun-ara` | Login/register forms, offline shell, product search | Mevcut UI korunuyor; final polish bekliyor |
| Uygulama kabuğu | `/`, `/insights`, tüm workspace route'ları | `AppShell`, `QuickNavigation`, `ThemeToggle`, loading/error | Faz 2–3 aktif |
| Satış | `/sales`, `/sales/history`, `/sales/history/[id]` | `PosTerminal`, collection/debt/favorites panels, print button | Faz 4 ilk tur tamamlandı |
| Ürün ve stok | `/products`, `/products/new`, `/products/[id]`, edit/stock/packages/supplier-prices | product table, identity fields, import form, stock/count screens | Faz 5 bekliyor |
| Ürün araçları | `/products/import`, `/products/analysis`, `/products/labels`, `/products/pricing`, `/products/campaigns`, `/products/counts` | bulk workflows, filters, previews, tables | Faz 5 ilk tur tamamlandı |
| Cari | `/customers`, `/customers/[id]` | customer list, statement, payment reminder | Faz 4/7 bekliyor |
| Tedarik ve satın alma | `/suppliers`, `/suppliers/[id]`, `/purchases`, `/purchases/orders` | supplier detail, purchase form, order form | Faz 6 ilk tur tamamlandı |
| Kasa | `/cash`, `/cash/plan` | close form, expense and budget surfaces | Faz 6 ilk tur tamamlandı |
| Muhasebe | `/accounting`, `/accounting/backups`, `/accounting/books`, `/accounting/trial-balance` | accounting pages, backup state, export routes | Faz 7 ilk tur tamamlandı; books/trial-balance API route |
| Rapor ve zeka | `/reports`, `/smart-assistant` | report dashboard, assistant decisions/chat/cash | Faz 7/8 ilk tur tamamlandı |
| Yönetim | `/staff`, `/categories`, `/pos-devices/history` | staff/category/admin surfaces | Faz 8 ilk tur tamamlandı |
| API/offline | `/api/**`, `/pos-offline`, `/offline-setup`, manifest/service worker | No visual redesign of contracts; status surfaces only | Faz 9 regression |

## Definition of Done checklist

- `pnpm build` geçti; TypeScript ve hedefli ESLint kontrolleri temiz. Backup modülündeki mevcut dinamik filesystem erişimi yalnızca Turbopack uyarısı olarak kaldı.
- İzole procurement Chromium E2E: 1/1 geçti. Önceki UI_MATRIX light/dark desktop/mobile çıktıları korunuyor; canlı DB, migration, deploy ve GitHub push yapılmadı.

## Change log — 22 December 2026 continuation

- Sales history, receipt, stock counts and campaigns were brought into the shared `pos` / `products` theme surfaces without changing actions or print behavior.
- Procurement, orders, cash, budget, customers and suppliers were brought into the shared `business` surface tokens.
- Accounting, reports and backup screens were brought into `finance`; staff, categories, POS device history and Smart Assistant were brought into `admin`.
- Shared card, border and text token mappings were added for finance and administration surfaces. Backend/API contracts were not changed.

- [ ] Her route mevcut davranışını koruyarak ortak görsel sistemle uyumlu.
- [ ] Desktop/tablet/mobile ve light/dark kontrolleri gerçek Chromium ile yapıldı.
- [ ] Klavye odağı, skip link, dialog, form label ve reduced motion kontrolleri tamamlandı.
- [ ] Loading, error, empty, success ve destructive action durumları görünür.
- [ ] POS hızlı kullanım ve offline nakit/veresiye kısıtları korunuyor.
- [ ] Finansal değerler ve backend iş kuralları UI çalışmasıyla değişmedi.
- [ ] TypeScript, ESLint, Prisma validate, production build ve hedefli E2E geçti.
- [ ] Ekran görüntüleri yalnızca izole/test verisiyle kaydedildi.
- [ ] Bilinen teknik engeller ve manuel kabul maddeleri tamamlanma raporunda açıkça listelendi.

## Değişiklik günlüğü

### 22 Aralık 2026 — Faz 1–3 başlangıcı

- Mevcut route/component envanteri çıkarıldı.
- Foundation tokenları ve uygulama kabuğu için `data-ui-sidebar`, `data-ui-topbar`, `data-ui-command` ve aktif navigasyon yüzeyleri eklendi.
- Sidebar artık light/dark temada ortak sidebar tokenlarını kullanıyor; topbar ve seçim/odak yüzeyleri ortak tokenlara bağlandı.
- İzole Chromium koşusunda procurement akışı geçti; UI_MATRIX 390/1440 px açık/koyu ekran görüntüleri üretildi ve incelendi (`test-results/ui/dashboard-1440-light.png`, `test-results/ui/dashboard-390-dark.png`).
- Mobilde iki kolonlu KPI yüzeyi, menü/topbar ve dar ekran aksiyonları; masaüstünde sidebar, mağaza bağlamı ve aktif navigasyon doğrulandı.
- E2E kabul metni yeni aktarım özeti (`1 işlendi, 0 atlandı`) ile hizalandı. Prisma Dev `portal "" does not exist` hatası ayrı teknik takipte kaldı.
- Command palette içindeki sabit beyaz/gri yüzeyler tema tokenlarına taşındı; sonuç, hata, boş durum ve klavye yönlendirme yüzeyleri korunarak dark mode ile uyumlandı.
- Dashboard ana arka planı ve kritik aksiyon/istatistik metinleri ortak `background`, `foreground`, `border` ve `muted` tokenlarına taşındı; finansal hesaplama ve route davranışı değişmedi.
- İkinci izole Chromium turu: `tests/e2e/procurement.spec.ts` 1/1 geçti; UI_MATRIX screenshot paketi yeniden üretildi.
- POS route'u `data-ui-page="pos"` ile token kapsamına alındı; sepet/ürün/ödeme yüzeylerinde sabit beyaz-gri sınıflar açık/koyu kart, border ve metin tokenlarına eşlendi. Üçüncü izole Chromium turu 1/1 geçti.
- Ürün listesi, stok analizi, etiket ve fiyat sayfaları `data-ui-page="products"` ile ortak kart, border, metin ve muted yüzeylerine bağlandı. Filtreler, fiyat/stock hesapları ve action davranışları değiştirilmedi.
- Dördüncü izole Chromium turu: `tests/e2e/procurement.spec.ts` 1/1 geçti; ürün route ekran görüntüleri yeniden üretildi.

## Sonraki güvenli iş

Faz 4'te satış geçmişi ve müşteri/tedarikçi özetlerini tamamla; Faz 5'te sayım, stok analizi, etiket, fiyat ve kampanya etkileşimlerini ekran bazında sonlandır.
