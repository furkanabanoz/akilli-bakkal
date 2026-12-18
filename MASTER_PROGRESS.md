# Akıllı Bakkal — Ultimate ERP ilerleme kaydı

## Hedef ve güvenlik sınırları

Kaynak: 18 Aralık 2026 tarihli kullanıcının Ultimate Master ERP talimatı. Mevcut uygulama geliştirilecek; yeniden yazılmayacak. Online nakit/kart/veresiye/çoklu ödeme korunacak; offline finansal işlemler yalnızca nakit/veresiye satış olacak. Cihaz kaydı, WebAuthn ve PIN geri getirilmeyecek. Gerçek iş verisi silinmeyecek; gerçek veritabanında test satışı/tahsilatı yapılmayacak. Güvenli migration'lar ancak güncel yedek, bütünlük ve izole doğrulama sonrasında uygulanabilir. Deployment/push yapılmayacak.

## Başlangıç durumu

- Branch: `local-guncel`; başlangıçta 135 değişmiş/izlenmeyen dosya. Önceki kullanıcı/ajan çalışmaları korunacak; kontrolsüz git add yapılmayacak.
- Önceden uygulanmış 32 migration; son işlemde Prisma status/validate, favori tablosu ve kasa unique indeksi gerçek veritabanında doğrulandı. Yeni iş öncesinde durum yeniden kontrol edilecek.
- Mevcut POS: çoklu sepet, kalıcı taslak, rezervasyon, nakit/kart/veresiye/çoklu ödeme, akıllı dağılım, favori/ürün paneli, birimli satış, borç göstergesi, hızlı online tahsilat.
- Mevcut offline: Dexie katalog, stok rezervasyonu, kalıcı satış kuyruğu, idempotency, sekmeler arası sahiplenme, otomatik retry/katalog mutabakatı ve belirsiz online satış kurtarma.
- Eksik: tarayıcı yeniden açıldığında aynı POS'un PIN olmadan offline başlatılması. Eski statik giriş hâlâ eski kişisel doğrulayıcı bileşenine bağlı; mevcut worker yalnızca bilgi sayfasına düşüyor.
- Mevcut muhasebe/alış/stok/cari/kasa/rapor/personel modülleri var; yeni master kapsamındaki tamamlanma durumları ilgili aşamada kod ve testlerle doğrulanacak. Önceki testlerin başarılı olması yeni ERP özelliklerinin tamamlandığı anlamına gelmez.

## Aşamalar

| Aşama | Durum |
| --- | --- |
| 0 — Mevcut durum, gereksinimler ve plan | Tamamlandı; ayrıntılı modül denetimleri kendi aşamalarında |
| 1 — Offline yeniden açılış/kurtarma/senkronizasyon | Tamamlandı; hedefli tarayıcı ve kuyruk testleri geçti |
| 2 — Yedekleme ve kurtarma yönetimi | Şifreli CLI, OWNER ekranı ve izole public geri yükleme doğrulandı; gerçek scheduler kurulumu ortam yanıtını bekliyor |
| 3 — Stok sayımı/fire/parti/koli/öneriler | Devam ediyor; taslak/onaylı sayım alt aşaması tamamlandı, diğer başlıklar bekliyor |
| 4 — Veresiye/limit/vade/ekstre | Bekliyor |
| 5 — Fiyatlandırma/geçmiş/kampanyalar | Bekliyor |
| 6 — Tedarikçi/sipariş/teslim/iade | Bekliyor |
| 7 — Muhasebe ve mutabakat/raporlar | Bekliyor |
| 8 — Kasa/gider/bütçe | Bekliyor |
| 9 — Toplu ürün/barkod/etiket/çıktılar | Bekliyor |
| 10 — İşletme göstergeleri/öneriler | Bekliyor |
| 11 — Personel ve güvenlik denetimi | Bekliyor |
| 12 — Arayüz ve performans | Bekliyor |
| 13 — Kapsamlı regresyon/finansal doğrulama/build | Bekliyor |
| 14 — Son rapor/kullanım kılavuzu/canlı hazırlık | Bekliyor |

## Aşama 1 teknik kararları

- Ayrı satış uygulaması kurulmayacak. Statik offline giriş, mevcut `PosTerminal` bileşenini ve aynı Dexie/kuyruk/taslak kodunu paketleyecek.
- Service worker kişisel HTML/RSC/API yanıtı saklamayacak; yalnızca anonim POS kabuğu ve statik varlıklar cache'lenecek.
- Önceden online giriş ve mağaza/kullanıcı kapsamı doğrulanmış katalog/açık kasa hazırlığı gerekli. Yerel bağlam sunucu kimlik kanıtı değildir; senkronizasyonda normal kullanıcı/rol/mağaza kontrolleri devam edecek.
- Açık logout veya kullanıcı değişimi yerel açılış bağlamını geçersizleştirecek, ancak satış/sepet/kuyruk kayıtlarını silmeyecek. Gecikmiş eski kullanıcı async sonuçları yeni kullanıcının bağlamını yeniden oluşturamayacak.
- Offline giriş yalnızca offline modda çalışacak; sunucu erişimi geri geldiğinde taslaklar kalıcılaştırılıp normal `/sales` sayfasına dönülecek. Online yetki süresi bitmişse normal sunucu authentication uygulanacak.
- Veri tahliyesi, depolamanın kullanıcı tarafından silinmesi veya fiziksel cihaz arızası karşısında mutlak kurtarma garantisi verilmeyecek. Desteklenen tarayıcılarda persistent storage isteği değerlendirilecek.

## Bu master görevin test/migration/commit kaydı

Aşama 1: TypeScript ve hedefli ESLint başarılı. 9 hedefli offline test başarılı; son CacheStorage sınırı doğrulamasıyla cold-start testi ayrıca başarılı. Gerçek kalıcı Chromium profili offline kapatılıp açıldı, aynı `/sales` URL'sinde Nakit/Veresiye çalıştı, yanıt kaybı sonrası iki satış birer kez aktarıldı ve A/B taslak izolasyonu korundu. Backend bu browser testinde yerel HTTP fixture'dır; gerçek finansal doğruluk ayrı PostgreSQL testleri ve son regresyon kapsamındadır. Fiziksel elektrik kesintisi testi yapılmadı.

İlk cold-start testi başarısızdı: online sayfaya erken dönüş in-flight sync isteğini kesiyor, kayıt 120 saniyelik stale süresini bekliyordu. Timeout artırılıp hata gizlenmedi; handoff ortak sync promise'ini ve taslak kaydını bekleyecek şekilde düzeltildi. Son test 7.2 saniyede başarılı oldu.

Yeni sunucu migration'ı yok. IndexedDB v11 yalnızca yerel oturum bağlamı tablosunu ekler. Queue retry orijinal payload/kasa/kimlik/işlem anahtarını değiştirmez. SYNCHED kayıt yeniden açılmaz; yanlış kullanıcı ve eski deneme sürümü reddedilir.

Aşama 1 dosyaları: `src/lib/offline/recovery-session.ts`, `db.ts`, `lock-personnel.ts`, `queue.ts`, `use-offline-catalog.ts`, `use-offline-sync.ts`, `use-sale-drafts.ts`; mevcut POS bileşeni; `src/offline-entry.tsx`, `scripts/build-offline-pos.mjs`, `public/sw.js`, `public/pos-offline.html`; `tests/offline/cold-start.spec.ts`, `storage.spec.ts`, `browser-entry.ts`; `.gitignore` ve `docs/offline-recovery.md`. Offline CSS artık aynı uygulama/Tailwind kaynaklarından üretilen artefakttır.

Git: başlangıçtaki 135 dosyalık önceki çalışma ağacını kontrolsüz tek commit'e almamak için yeni recovery yardımcı/test/dokümantasyon dosyaları ayrı commit'lenecek. Önceden değiştirilmiş dosyalardaki entegrasyonlar silinmeden çalışma ağacında korunacak ve sonraki kapsam denetiminde ayrı ele alınacak. Gizli/yedek dosyalar commit'e alınmayacak.

## Sıradaki iş

Aşama 2: mevcut yedekleme scriptini güvenli, şifreli, doğrulanabilir ve tekrarlanabilir yönetime dönüştür; geçmiş/OWNER ekranı, scheduler kurulum dosyaları ve izole geri yükleme kontrolü ekle. Scheduler hedefi yanıtı beklenirken ortam bağımsız kod ve güvenli testler ilerletilecek. Çalışan gerçek scheduler doğrulanmadan otomatik yedek çalışıyor denmeyecek.

## Aşama 2 doğrulama kaydı

- AES-256-GCM akış şifreleme, iki SHA-256, tam pg_restore SQL çözümleme, özel dizin, ortak dizin kilidi, hata geçmişi, isteğe bağlı doğrulanan ayna ve açıkça etkinleştirilen saklama politikası eklendi. Eski düz yedek CLI güvenli girişe dönüştürüldü. DPAPI Windows sarmalayıcısı isteğe bağlıdır; taşınabilir harici anahtar desteklenir. Anahtar/bağlantı loglanmaz. Supabase harici dosyaları ve senkronize edilmemiş tarayıcı satışları kapsam dışıdır.
- OWNER `/accounting/backups` ekranı ve muhasebe bağlantısı eklendi. Manuel CLI hazır; production restore API yok. Scheduler için günlük/haftalık/aylık kurulum komutları belgeli ancak hiçbir gerçek görev kurulmadı. Ortam yanıtı bekleniyor. DPAPI tek başına hesap/işletim sistemi kaybına karşı taşınabilir felaket kurtarma değildir.
- Gerçek veritabanından yalnızca okuma ile alınan yeni şifreli yedek: `2026-12-18T01-13-51-173Z-fca31c660728`; 574158 bayt; SHA-256 `9235cf12ff52d1f78616becacbf30daf891f22090748587164760699b8babe2b`. 01:23:42Z izole loopback/SCRAM PostgreSQL public geri yüklemesi başarılı: 36 tablo. Canlıya yazılmadı. Tam yönetilen Supabase şemalarının geri yüklenebilirliği bu testin iddiası değildir.
- İlk doğrulamalarda Windows pg_ctl pipe bekleme sorunu, eksik pg_restore çıktı parametresi ve bir ChildProcess TypeScript tipi hatası bulundu; düzeltildi ve ilgili kontroller tekrar çalıştırıldı. Son TypeScript ve hedefli ESLint başarılı. İki şifreleme güvenlik testi başarılı (roundtrip, yanlış anahtar, bozulan arşiv, public dizin reddi, anahtar ve bağlantı sınırları).
- Sunucu migration'ı yok. Önceden var olan finansal kayıtlar değiştirilmedi. Aşama 1 yeni dosyalar commit'i `4118c79`; mevcut kirli dosyalardaki entegrasyonlar korunuyor.
- Sıradaki: mevcut stok sayımı/fire servislerini yeniden kullanarak stok aşamasındaki eksikleri tamamlamak; scheduler hedefi yanıtı geldiğinde güvenli kurulumunu ayrıca ele almak.

## Aşama 3 — Sayım alt aşaması

- Yeni taslak/onay/iptal belge ve satırları, kategori kapsamı, ürün/barkod arama, sayım farkı CSV ve geçmiş ekranları eklendi. OWNER/MANAGER sunucu ve servis katmanında doğrulanır. Taslak finansal kayıt oluşturmaz. Sayım onayı mevcut stok değerleme ve muhasebe servislerini aynı transaction içinde yeniden kullanır. Satır kilidi ve sürüm kontrolü mükerrer onayı/sekme çakışmasını engeller. Stok değişirse tüm belge geri alınır ve açık yeniden sayım gerekir.
- `20261218040000_add_stock_count_drafts` güvenli additive migration'ı ön onay kapsamında canlıya uygulandı: yalnızca StockCount ve StockCountLine yeni tabloları. Eski migration dosyaları değiştirilmedi. Önce 32 migration checksum doğrulandı; açık kasa 1 ve partial unique indeks valid/ready/unique. Sonra yeni yedek `2026-12-18T01-44-11-935Z-f8c8296e8e2d` alındı (574158 bayt; SHA-256 `ff857c495d6184e7ba91cc2219d126c05796ee1b43460a150fcf243f67c220d9`). İzole public geri yükleme ve migration deploy başarılı; mevcut 35 iş tablosunun tüm satır JSON hash/sayıları değişmedi. Canlı son kontrol 33 migration, pending yok, iki tablo mevcut, Prisma Client sorguları başarılı; açık kasa hâlâ 1 ve indeks doğru.
- Yeni PostgreSQL testlerinde taslakta stok/fiş olmaması, iki paralel onayda tek hareket/fiş, dengeli maliyet kaydı, tüm belge rollback'i, yeniden sayım, rol/mağaza izolasyonu ve eşzamanlı taslak sürümü geçti (3 test). Gerçek paralel stok çıkışı testi ayrıca eklenip son çalıştırmada doğrulanacak. Mevcut valued damage/count muhasebe regresyon testi ayrıca geçti (1 seçili, 39 filtre dışı test çalıştırılmadı). TypeScript ve hedefli ESLint başarılı; ürün listesinde önceden var olan unused ArrowUpRight uyarısı var, hata yok.
- Gerçek veritabanında test sayımı veya stok/finansal işlem oluşturulmadı. Parti/FEFO, paket dönüşümleri ve diğer stok başlıkları henüz tamamlanmadı.
- Tarihsel sayım ürün ad/birim snapshot alanları eklendi; bilinmeyen eski değerler doldurulmadı. Birim değişimi onayı engeller ve yeniden sayım ister. Yeni `20261218050000_snapshot_stock_count_products` yalnızca nullable iki alan ekler; uygulanmış önceki migration değiştirilmedi. Yeni yedek `2026-12-18T02-02-40-753Z-b3232d4af899`: 582681 bayt, SHA-256 `8d2ebc99efd66c4cfcabb2998501fcbafba1c4cfdfc82d317cf1084a9465c6c9`. İzole public geri yükleme/migration, 37 mevcut iş tablosunda satır sayısı/hash korunması doğrulandı. Canlıya güvenli migration uygulandı; son status/validate ayrıca doğrulanıyor.
- Sayım son testi: **5 PostgreSQL testi başarılı**; gerçek paralel stok çıkışı, ad/birim değişimi, transaction rollback, idempotency, yetki/mağaza ve sürüm kontrolü dahil. TypeScript/hedefli ESLint başarılı. Sayım alt aşaması belgeleri `docs/stock-counts.md` içinde. Browser UI ve tam production build son regresyon kapsamındadır; yapılmış gibi gösterilmedi.

## Aşama 3 — Fire/zayi alt aşaması

- Mevcut stok çıkış formuna bozulma/SKT/kırılma/hasar/kayıp/hırsızlık/diğer ayrıntıları eklendi; eski seçenekler korunuyor. Ayrıntı mevcut hareket notunda, kullanıcı/tarih/miktar/maliyet mevcut StockMovement'ta saklanır. Geçmişte bilinen maliyet etkisi gösterilir, bilinmeyen maliyet uydurulmaz.
- Yeni `recordStockWaste`, mevcut stok/değerleme çekirdeğini transaction içinde yeniden kullanır. Form UUID'si, kapsamlı advisory lock ve tekil AuditEvent ile tekrar gönderim güvenliği sağlar. Stok, muhasebe ve audit atomiktir. Miktar/neden/not/ürün/personel değiştirilmiş aynı anahtar reddedilir. OWNER/MANAGER yetkisi ayrıca servis içinde kontrol edilir. Yeni migration yok; mevcut finansal hesap eşlemesi değiştirilmedi.
- İlk iki yeni integration testi Prisma void deserialization nedeniyle başarısızdı; lock sorgusu mevcut muhasebe örneğindeki gibi `$executeRaw` yapıldı. Son iki yeni test + mevcut valued damage/count regresyonu: **3 başarılı, 41 test filtre nedeniyle çalıştırılmadı**. Geçici Windows runner regex'inde shell pipe/tırnaklama hataları vardı; test konfigürasyonuna alınarak düzeltildi, bunlar uygulama finansal hatası değildir. İki neden eşleme unit testi başarılı. Son TypeScript/hedefli ESLint hatasız; stok sayfasında önceden var olan unused TrendingDown uyarısı mevcut.
- Dosyalar: `src/lib/stock-waste.ts`, `waste-reasons.ts`, `stock.ts`; mevcut ürün stok action/sayfası; `tests/integration/stock-counts.test.ts`, `tests/unit/waste-reasons.test.ts`, `docs/stock-waste.md`. Üretimde test işlemi yapılmadı. Gerçek scheduler hâlâ ortam yanıtını bekliyor. Son canlı status/validate: **34 migration güncel, pending yok, kasa indeksi doğru, açık kasa 1**.
- Sıradaki stok alt aşaması: satış hızı/hareketsiz stok ve eksik veri durumunu dürüst gösteren sipariş analizleri; parti/FEFO ve ambalaj dönüşümleri henüz yok. Diğer ERP aşamaları bekliyor.

## Aşama 3 — Salt okunur stok analizi alt aşaması

- Ürünler içinden erişilen OWNER/MANAGER stok analizi, mağaza/kategori/ürün-barkod filtresi ve 50 satır sayfalama eklendi. Türkiye takvim sınırlarıyla net 7/30/90 miktar, 30 günlük hız, tahmini karşılama, 30/60/90 hareketsizlik, gerçek kayıtlı stok değeri gösterilir. İptal/gelecek satışlar hariç; iadeler kendi satış satırından düşülür. Bozuk iade miktarı incelemeye gösterilir. Bilinmeyen maliyet/hız/tedarik verisi uydurulmaz.
- Decimal sipariş hesaplayıcısı hazır; tedarik süresi/güvenlik/açık sipariş henüz bağlı değil, dolayısıyla UI kesin öneri veya otomatik sipariş üretmez. Tarihsel ortalama stok eksikken devir oranı iddiası yok. Kaynak/veri kısıtları ekranda ve `docs/inventory-insights.md` içinde açık.
- **4 unit + 2 PostgreSQL testi başarılı**, TypeScript ve hedefli ESLint başarılı. SQL testleri Türkiye gece sınırı, iadeler, iptal/gelecek satışlar, mağaza izolasyonu, sayfalama ve bozuk iadeyi doğruladı. Gerçek veriye yazılmadı; migration yok. `getInventoryInsights` yalnızca okur.
- Sıradaki: mevcut stok değiştiren tüm giriş noktalarını inceleyip parti/FEFO ve ambalaj dönüşümünü finansal çekirdeği bozmadan tamamlamak. Stok aşaması henüz tamamlanmadı; diğer ERP aşamalarına erken geçilmedi.
