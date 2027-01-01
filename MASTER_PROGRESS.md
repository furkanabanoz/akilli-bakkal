# Akıllı Bakkal — Ultimate ERP ilerleme kaydı

## 27 Aralık 2026 — Ürün veresiye iade, mutabakat ve yayın kapıları

- PC-P0-04 VERIFIED (CI #57): ödenmemiş ürün veresiye satırında kısmi iade ve kalan satışın iptali satış anındaki bedel üzerinden atomik stok/cari/yevmiye kaydıyla çalışır. Tahsilat geçmişi bulunan satırlarda güvenli ret. Mağaza kapsamı ve eski teklif koruması test edildi. Commit `0b0c884`.
- PC-P0-05 VERIFIED (CI #57): ürün bazlı satır/anapara/tahsilat, cari, kasa ve muhasebe bağlantı mutabakatı eklendi; kontrollü kasa hareketi tutarsızlığı yakalanıyor. 550 birim, 192 entegrasyon geçti, 1 atlandı; migration compatibility 1/1.
- PC-P0-06 VERIFIED (CI #60): ürün veresiye tabloları mağaza reset kapsamına eklendi; şifreli yedekten ayrı PostgreSQL'e geri yükleme ve kalan kayıt sıfır kontrolü geçti. İlk CI #59'da Linux izole cluster socket başlatma sorunu bulundu; `2ba1001` ile düzeltildi. Canlı reset, veritabanı yazma veya migration yapılmadı.
- PC-P1-01 PARTIAL: CI #58 ve #60 üretim derlemesi, Prisma validate ve backup trace güvenlik kontrolü geçti; CI #58 tam tarayıcı koşusunda 45 geçti, 1 atlandı, 2 başarısız (ürün veresiye fixture PostgreSQL parametre türü ve stok sayımı ValidityState serileştirmesi); iki test adayı düzeltildi ve CI tekrarına alındı. Ürün veresiye OWNER/kart tahsilatı özel E2E test kodu `d50dd3f` commit'inde.
- PC-P0-07 BLOCKED: kullanıcı fiyat farkının SMMM/sözleşme/belge politikası doğrulanana kadar kapalı kalmasını açıkça onayladı. Fiyatı değişmiş borca otomatik kayıt açılmadı.
- PC-P0-08 VERIFIED (CI #61, isolated PostgreSQL): OWNER, aynı tutarlı nakit tahsilat için append-only tersleme, açık kasa satır kilidi, bakiye/anapara/muhasebe/mağaza ve idempotency kontrolleri; additive migration ve entegrasyon testi. Kart ve fiyat farkı tersleme kapalı. 550 birim / 193 entegrasyon geçti, 1 atlandı; migration compatibility, backup/restore/reset, Prisma, build ve trace kapıları geçti.
- PC-P1-02 VERIFIED (CI #62 targeted browser + migration/RLS): CI #61 üç stok sayımı E2E testini doğruladı; ürün veresiye tarayıcı testi gerçek arşiv koruma mesajını aldı, Next.js route announcer nedeniyle strict locator çakıştı. Hedefli alert, nakit tersleme ve kart tahsilatı tarayıcı akışı, RLS saldırısız test ve mevcut cari kayıt migration koruması eklendi. CI #62: bütün finans/preflight ve hedefli tarayıcı kontrolleri geçti; tam E2E koşusu devam ediyor. Eski, retire edilen WebAuthn/PIN offline testi skip; yerine kullanılan güncel offline recovery browser suite ayrı CI job olarak eklendi.
- PC-P0-09 CANDIDATE: müşteri ekranında OWNER-only, aktif muhasebe, sıfır mevcut bakiye, anlaşma referansı ve onay ile yeni ürün veresiye etkinleştirme hazırlandı. `PRODUCT_CREDIT_ACTIVATION_ENABLED=1` server-side release flag varsayılan kapalı, yalnız CI tarayıcı fixture'larında açıldı. Fiyat farkı/otomatik eski borç dönüşümü yok. CI #63 offline 16/16 geçti.
- PC-P1-03 CANDIDATE: CI #62 full E2E 44 geçti, 3 başarısız, 1 eski onboarding skip. Cash budget foreign category, product edit protected package barcode, staff forged target testleri form hydration/reset yarışından şüpheli (backend kapsam/guard kodu incelendi; root cause test ile yeniden doğrulanmalı). Hydration sonrası aynı browser task içinde FormData içeriğini doğrulayan atomik forged-form submit helper ve hedefli üç test eklendi. Backend guard'lar gevşetilmedi.
- Açık: son tarayıcı kabulü, tahsilat tersleme kapsamı (kart için dış ödeme iade/mutabakat kanıtı), tam E2E sonucu, gerçek production yedek/izole restore ve RLS/rol doğrulaması, migration geçiş sırası ve yayın sonrası smoke. Üretim hedefi `akilli-bakkal-son-surum` değişmedi. Production readiness NOT READY.
- Kanıtlar: https://github.com/furkanabanoz/akilli-bakkal/actions/runs/52141655138 ; https://github.com/furkanabanoz/akilli-bakkal/actions/runs/52142334371


## 27 Aralık 2026 — Ürün veresiye kritik onarım checkpoint'i

- PC-P0-01 VERIFIED: CI #52 Prisma P1012, 69 bayt FK adı. `83593ed` mevcut SQL'in PostgreSQL'de oluşan 63 bayt adını Prisma map ile eşleştirdi; migration checksum'ları değiştirilmedi. CI #53 başarılı.
- PC-P0-02 VERIFIED: `d234a61` eşzamanlı CARD aynı anahtar tekrarının tek tahsilat oluşturmasını, farklı anahtarlı eski teklif reddini, sıfır kalan miktar/anapara, kasa hareketi ve 108/120 fişini doğruladı. CI #54 başarılı.
- PC-P0-03 VERIFIED: `7d5e192` açık ürün borcu olan müşterinin arşivlenmesini store→customer kilit sırasıyla engeller; borç kapandıktan sonra arşivlemeyi, toplam PAYMENT sayısını ve hata mesajını doğrular. CI #55 başarılı; bağımsız salt okunur incelemede engelleyici bulgu yok.
- Son kaynak commit'i: `7d5e192811bb7db00a3802b1c97241801a16f1df`. CI #55: 550 unit, 190 integration geçti / 1 atlandı / 0 başarısız; migration compatibility 1/1, Prisma generate ve TypeScript geçti. https://github.com/furkanabanoz/akilli-bakkal/actions/runs/52105123627
- AÇIK: Fiyat farkı belgesi ve onaylı muhasebe/KDV politikası ile gerçek settlement; ürün veresiye iadesi/iptali, tahsilat tersleme, reset/yedek/mutabakat, eşzamanlı satış/arşiv testi, UI aktivasyon ve tarayıcı/E2E, production build. Fiyat farkı ve ürün veresiye iadesi şu an fail-closed. Production readiness NOT READY.
- Yalnızca kullanıcı tarafından onaylanan `development/product-credit` branch'i değiştirildi; master, canlı DB, production migration veya deploy yok. Yerel kullanıcı çalışma ağacı bu ortamda mevcut değil.


## 26 Aralık 2026 — Nihai proje denetimi / Phase 1 Sprint 2

### Son doğrulanmış durum

- Sayfa tam kontrol kabulü: **13/45**; erişim **45/45**; handler yetkilendirme **18/18** (iş kuralı kabulü ayrı).
- Düzeltilen yeni bulgu: ürün profilinde satış KDV’si kâra dahil ediliyordu. Net kâr/marj/oran ve stok kârı düzeltildi; bağımsız inceleme ve tarayıcı geçti.
- Yeni testler: ürün düzenleme 1/1 + backend scope 2/2; LEGACY/ACTIVE stok 2/2; profil 1/1; tedarikçi fiyat karşılaştırması 1/1 (boş/foreign dahil); ambalaj 1/1; liste/toplu fiyat 2/2. Altı pozitif tahsilat/ödeme kanalını kapsayan bağımsız defter/yevmiye/tekrar testi 1/1 geçti; ek audit/yevmiye satır sayısı kontrolü hazırlanıyor.
- Son kalite kapısı: KDV düzeltmesi sonrası üretim derlemesi, TypeScript, hedefli lint ve 69 manifest gizlilik taraması geçti.
- Bu dilimde kanıtlanmış açık yeni P0/P1 yok; tamamlanmamış kabul görevleri kapalı sayılmıyor. Sonraki kesin iş: stok sayımı liste/detay tarayıcı regresyonu ve altı kanallı ödeme testi ek audit kontrolleri. Production işlem/push/deploy yok.

- Güncel checkpoint: mevcut kontrollerin tam işlevsel denetimi **6/45**, rota erişimi **45/45**, handler yetkilendirme sözleşmesi **18/18**. Ürün oluşturma genişletilmiş tarayıcı testi geçti. Ürün düzenleme 1/1 geçti; eksik doğrudan mutation kapsamı nedeniyle PARTIAL. Gerçek müşteri/tedarikçi negatif bakiye iadeleri ve altı ödeme kanalı ret regresyonları geçti. Yedek metaverisinde bozuk kayıtların ekranı/diğer hata kayıtlarını bozması ve limit nedeniyle geçerli geçmişi gizlemesi düzeltildi; 2/2 birim ve son 1/1 tarayıcı geçti. DOM tip hataları düzeltildi; üretim derlemesi, tip/lint ve 69 manifest gizlilik kontrolü geçti. Sıradaki iş: stok kontrolleri ve ürün düzenleme mağaza sınırı mutation regresyonları. Nihai kabul açık; canlı işlem yok.

- Önceki checkpoint (tarihsel): tedarikçi iadesi ve personel tarayıcı testi sonrası 4/45 sayfa doğrulanmıştı; sonraki doğrulamalar yukarıdaki güncel sayıya dahildir.

- Ana görev sürüyor; Phase 0 ve Sprint 1 kullanıcı tarafından kabul edildi, yeniden başlatılmadı. [45 sayfa / 18 handler ana matrisi](./docs/intelligence/ACCEPTANCE_MATRIX.md) erişim ile tam işlevsel kabulü ayrı izler.
- OWNER/MANAGER/CASHIER bağımsız erişim shard’ları geçti (208 oturum ret kombinasyonu korunuyor). Timeout kökü, açık kasa nedeniyle devre dışı düğme ve sınırsız POST bekleyicisiydi; yalnızca süre artırımıyla kapatılmadı.
- Beş yeni negatif cari/avans/iade sınıflandırma regresyonu izole gerçek PostgreSQL’de geçti. Migration compatibility ayrı 1/1 geçti; önceki filtre-dışı test açıklandı. Kabul edilmiş concurrency yeniden çalıştırılmadı.
- Asistan kararları DB’ye yazıldığı halde ekranda eski kartın kalması giderildi: başarılı karar/ayar yazımından sonra ilgili sayfalar revalidate edilir. OWNER derin tarayıcı regresyonu dört karar durumunu ve kalıcılığı doğruladı.
- [Sprint 2 canlı checkpoint](./docs/intelligence/PHASE_1_SPRINT_2_2026-12-26.md): kategori, gider planı ve imzalı offline handler testleri; kalan sayfalar ve tam finans/handler kabulü açık. Canlı DB, production migration, push/deploy yok; yerel değişiklikler korunuyor.

**Signature Edition:** [Ekran kabul matrisi](./SIGNATURE_DESIGN_PROGRESS.md) ve [tasarım sistemi](./SIGNATURE_DESIGN_SYSTEM.md). Tüm uygulamanın görsel kabulü henüz tamamlanmadı.

**Ultimate UI/UX:** Cari devir açığı OWNER hazırlık akışında kapatıldı; toplu önizleme, fark fişi, idempotency ve rollback yerel testlerde doğrulandı. Giriş/ortak kabuk/dashboard/POS ile ilgili değişiklik ve geçiş sınırları [teslim raporunda](MASTER_UIUX_DELIVERY_REPORT.md).

**V1.0 aktivasyon:** Reset → açılış → ACTIVE → ilk satış, izole ortamda doğrulandı. Hesap planı aktivasyonda zorunlu. Tarayıcı tam veri ölçümü ve 30 günlük izole yedek rotasyonu geçti. Üretim işlemleri yapılmadı; [geçiş kılavuzu](PRODUCTION_ACTIVATION_GUIDE.md) ve [açık engeller](FINAL_PRODUCTION_READINESS_REPORT.md).

**Test veri kapsamı:** Mevcut ticari ve finansal kayıtlar geliştirme/test verisidir. Eski belgeler tek tek onarılmayacak; onaylı mağaza temizliği öncesi boş mağaza işlem zinciri doğrulanır. [Reset rehberi](PRODUCTION_DATA_RESET_GUIDE.md).

**Final Production Master:** Salt okunur canlı muhasebe denetimi ve belge kapsamı, büyük veri SQL ölçümleri, termal fiş düzeni, otomatik izole geri yükleme ve seçili rota/rol kabulü [son raporda](FINAL_PRODUCTION_READINESS_REPORT.md). Canlı finansal kayıt, migration, push ve deployment yok.

**Ultimate Master Completion, 19 Aralık:** Dört online ödeme, stok/kasa/yevmiye tekilliği, atomik offline alındı, gerçek PostgreSQL regresyonu ve yedek geri yükleme denemesi doğrulandı. Canlı migration uygulanmadı. [Güncel üretim hazırlığı ve açık kabul listesi](FINAL_PRODUCTION_READINESS_REPORT.md).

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
| 3 — Stok sayımı/fire/koli/analiz | Açık sipariş hesabı bağlandı; SKT/PARTİ/FEFO KAPSAM DIŞI. |
| 4 — Veresiye/limit/vade/ekstre | Uygulandı; hedefli PostgreSQL ve mevcut POS tarayıcı regresyonu geçti. |
| 5 — Fiyatlandırma/geçmiş/kampanyalar | Önizleme, geçmiş ve kampanya satış entegrasyonu uygulandı. |
| 6 — Tedarikçi/sipariş/teslim/iade | Yerel entegrasyon ve izole testler geçti. Canlı geçmiş kontrol edildi; iade migration bekliyor. |
| 7 — Muhasebe ve mutabakat/raporlar | Mizan, yevmiye, büyük defter ve özet test edildi. |
| 8 — Kasa/gider/bütçe | Kapanış ve bütçe test edildi; plan migration bekliyor. |
| 9 — Toplu ürün/barkod/etiket/çıktılar | Excel ve barkod sınandı; fiziksel çıktı açık. |
| 10 — İşletme göstergeleri/öneriler | Analiz ve işlem bağlantıları uygulandı; tüm öneriler doğrulanmadı. |
| 11 — Personel ve güvenlik denetimi | Yetki ve audit kontrolleri; harici RLS açık. |
| 12 — Arayüz ve performans | Sipariş sayfalama ve hedefli mobil test; tüm cihazlar doğrulanmadı. |
| 13 — Kapsamlı regresyon/finansal doğrulama/build | İzole testler ve webpack geçti; eski kabul paketleri açık. |
| 14 — Son rapor/kullanım kılavuzu/canlı hazırlık | [Rapor](ULTIMATE_MASTER_REPORT.md) ve [kılavuz](docs/erp-kullanim.md) hazır. Canlı geçiş yapılmadı. |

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

## Aşama 3 — Ambalaj dönüşümü (devam ediyor)

- Pure Decimal dönüşümü ve mevcut alış hesaplayıcısını yeniden kullanan paket hesabı: 4 unit test başarılı. Paket toplamı/KDV/iskonto, temel miktar, 31 TL / 6 adet erken yuvarlama hatası, kilogram/adet sınırları doğrulandı. İlk unit koşusunda test config alias çözümlemedi; modülün aynı lib içindeki hesaplayıcı import'u relative yapıldı, test geçti.
- ProductPackage opt-in tanımı, yeni barkod merkezi kayıt bağı, sabit çarpan/birim ve arşivleme, satın alma paket snapshot alanları hazır. Alış formu paket seçimi ve temel stok önizlemesi, sunucuda authoritative paket çarpanı ve mevcut transaction/muhasebe yeniden kullanımı eklendi. Eski plain alışların idempotency fingerprint alanları değiştirilmedi. Temel barkod düzenleme ambalaj barkodunu silmez; ambalajı olan ürünün birimini yeniden yorumlama engellendi.
- `20261218060000_add_product_package_conversions` güvenli doğrulama sonrası **canlıya uygulandı**. Yeni ProductPackage tablosu, PurchaseItem'a nullable snapshot alanları ve unitCost NUMERIC(12,2)→NUMERIC(20,6) kayıpsız hassasiyet genişletmesi. Mevcut sayısal değerler hesaplanmadı/değiştirilmedi. Yedek `2026-12-18T03-32-18-086Z-d92e3e99b2ee`: 583106 bayt; SHA-256 `5c0a8941680a1d6078572509ac5ba28b5ca343fc48b12c58d0df414e5ee8ecd1`. İzole public geri yükleme/migration geçti; mevcut 37 iş tablosunun orijinal kolon/satır değerleri aynen korundu. Snapshot karşılaştırması yeni NULL kolonları hariç tutar ve NUMERIC değerleri float kullanmadan trim_scale ile canonical karşılaştırır; tip genişletmesindeki anlamsız son sıfırlar veri değişikliği sayılmaz.
- Son canlı status/validate: **35 migration güncel, pending yok; kasa indeksi doğru, açık kasa 1**. Gerçek veride test alış/satış yok. 2 PostgreSQL paket testi başarılı: 31 TL 6'lı paketten stok 6/değer31/tedarikçi borcu31/dengeli tek fiş; aynı anahtarla arşiv sonrası retry tek kayıt; barkod korunması, birim koruması ve mağaza/rol izolasyonu.
- Online/offline POS barcode metadata entegrasyonu kodlandı, henüz hedefli browser paket testi koşulmadı. Paket barkodları legacy `barcodes` dizisinden ayrı opsiyonel `packageBarcodes` alanında gönderilir; eski bundle/katalog istemcisi koliyi 1 adet sanamaz, yalnızca tanımaz. Aynı SKU stok rezervasyonları ve satış kuyruğu temel miktarlarla devam eder; dört online ödeme yöntemi ve offline nakit/veresiye akışının finansal hesaplayıcısı değiştirilmedi. Dexie schemaVersion değişmedi, opsiyonel alan mevcut kayıtları korur.
- Hedefli TypeScript/ESLint geçti; alış formundaki önceden var olan synchronous setState-in-effect hatası, browser UUID/tarih hazırlığının cancellable microtask'a alınmasıyla düzeltildi. Fatura ilk tarihi Europe/Istanbul kullanır. Paket UI/satış tarayıcı testi ve temel alış regresyonu bitmeden bu alt aşama tamamlanmış sayılmayacak. Parti/FEFO hâlâ bekliyor.
- Ambalaj alt aşaması son doğrulama: **4 unit + 3 yeni PostgreSQL + 5 mevcut alış regresyonu + 2 browser testi başarılı**. Son integration seçimi 8 geçti, 41 test filtre nedeniyle çalıştırılmadı. 2 browser testi mevcut cold-start/oturum izolasyonunu ve çoklu sepet/online dört yöntem/offline kısıtları + ikincil/paket barkod taramasını, offline paket satışında payload temel miktar 2 ve stok rezervasyonunu doğruladı. Paketli alış toplamı, maliyet, tedarikçi bakiyesi, muhasebe ve idempotency izole gerçek PostgreSQL üzerinde doğrulandı. Full build ve tam UI regresyonu son aşamada bekliyor.
- İlk paket browser koşusu Enter handler'ın yalnızca birincil barkoda bakması nedeniyle başarısızdı; handler ve filtre ikincil/paket barkodlarına genişletildi. Ek katalog testi eksik storeId içeren test oturumundan 401 aldı; güvenlik guard'ı korunup fixture düzeltildi. Son testler geçti. pg sürücüsünün mevcut query-concurrency deprecation uyarısı var; test hatası değil, dependency upgrade yapılmadı.
- Ürün profiline Koli/Paket bağlantısı eklendi. Belgeler: `docs/product-packages.md`. Canlıda test alış/satış/ambalaj kaydı oluşturulmadı. Mevcut veri/kuyruk silinmedi. Sıradaki stok alt aşaması: isteğe bağlı parti/SKT/FEFO; sipariş hesaplayıcısının tedarik verisine bağlanması satın alma sipariş aşamasıyla tamamlanacak. Stok master aşaması henüz tamamlanmadı.

## Aşama 3 — Parti/SKT/FEFO (başlandı, tamamlanmadı)

- Mevcut stok değiştiren 14 StockMovement.create noktası belirlendi: stock.ts, accounting/stock-service, accounting/opening-stock, sales/actions legacy satış/iade, purchases/actions legacy alış, products/new/actions. Stok değerleme algoritması değiştirilmeden aynı transaction içinde fiziksel lot dağıtımı yapılacak; yeni trigger/muhasebe hesabı kullanılmayacak.
- ProductLotTracking, InventoryLot ve LotAllocation modelleri ve `20261218070000_add_optional_inventory_lots` migration'ı **hazır ancak henüz canlıya uygulanmadı**. Ürünler otomatik parti takibine alınmayacak. Mevcut maliyet/lot bilinmiyorsa tahminle doldurulmayacak. SQL yalnızca 3 yeni metadata tablosu ve kısıt/index ekler; eski tablo kolonu/verisi değişmez.
- `lot-policy.ts`: İstanbul gün sınırı, satılabilir/karantina/SKT kontrolü, 7/15/30 gün uyarısı; ilk 3 unit testi geçti, canonical tarih kontrolü eklendi. `lot-tracking.ts` ve `inventory-movement.ts` henüz hiçbir mevcut finansal giriş noktasına bağlanmadı; bu nedenle çalışan satış akışı şu aşamada değişmedi. Yeni engine optional enabled takip yoksa no-op olacak; FEFO stok hareketiyle aynı transaction'da, idempotent hareket/lot bağıyla çalışacak ve finansal değerleme değil fiziksel dağıtım tutacak.
- Plan: güvenli yedek/izole DDL doğrulaması → metadata migration; OWNER/MANAGER açık başlangıç ve bilinmeyen stok sınıflandırması; tüm stok hareketi girişlerini ortak transaction hook'una bağlama; parti bazlı fire/sayım, iadede karantina, source/history; online/offline katalog ve satış öncesi SKT kontrolü; eski katalogla kuyrukta bekleyen takip öncesi satışları sessizce işlemeyip inceleme; yetki/eşzamanlılık/idempotency/rollback ve mevcut finansal regresyon testleri. Takipsiz ürünler ve online dört ödeme değişmeyecek. Whole-product sayımda takipli ürünlerin fiziksel dağılımını tahmin etmek yerine ayrı parti sayımı kullanılacak.
- Şu an bu alt aşama bitmiş değildir; admin UI, gerçek stok hook entegrasyonu, offline version/snapshot kontrolü ve lot integration testleri henüz yazılmadı. Gerçek veride hiçbir parti başlatılmadı. Son başarıyla biten commit: `07a892a` (ambalaj). Daha eski alt aşamalar: `96c08e5` stok analizi, `5b09e41` fire, `a53b5af` sayım, `6449fa3` yedekleme, `4118c79` offline recovery.

### Parti/SKT/FEFO kontrol noktası

- Önceki “migration uygulanmadı / stok hareketlerine bağlanmadı” notları artık geçerli değil. Şifreli güncel yedek izole PostgreSQL'e geri yüklendi; migration sonrasında 38 mevcut iş tablosunun orijinal satır değerleri korundu. Yalnızca üç yeni metadata tablosunu ekleyen migration canlıya uygulandı. Son status/validate: 36 migration güncel. Gerçek üründe takip açılmadı.
- Fiziksel lot yardımcısı 14 stok hareketi noktasına bağlandı. Mevcut PostgreSQL regresyonunda 48 test geçti, migration uyumluluk testi seçilmedi. Yeni hedefli PostgreSQL testi FEFO sırasını ve satılabilir miktar yetersizliğinde stok/lot rollback'ini doğruladı. TypeScript ve hedefli ESLint geçti.
- Modül tamamlanmadı: yönetim ekranı, offline katalog/senkronizasyon parti doğrulaması ve iade karantinası ile parti bazlı fire/sayımın uçtan uca doğrulaması bekliyor. Üretim deploy edilmedi.

### Parti yönetim ekranı

- Ürün profilinden erişilen OWNER/MANAGER ekranı eklendi: takip açma/kapatma, SKT zorunluluğu, kalan miktar ve giriş maliyeti, 7/15/30 gün uyarıları, sınıflandırma ve parti sayımı. Yazma işlemleri mevcut transaction servislerine bağlandı; mağaza ve ürün kapsamı sunucuda kontrol ediliyor.
- TypeScript başarılı; hedefli ESLint 0 hata, ürün profilinde mevcut 3 kullanılmayan import uyarısı. Bu adımda migration veya canlı veri yazımı yok. Offline parti bağlamı, parti seçerek fire, iade ve yönetim ekranının tarayıcı doğrulaması açık.

## Kapsam değişikliği — SKT/PARTİ/FEFO: KAPSAM DIŞI

Kullanıcı kararıyla parti yönetim ekranı, bağlantısı, uygulama servisleri ve 14 stok hareketi bağlantısı kaldırıldı. Önceki geliştirme notları tarihsel kayıttır. Uygulanmış migration ve Prisma modelleri korunur; mevcut parti verisi değiştirilmez ve normal işlemlerde okunmaz. SKT geçmiş ürün fire nedeni olarak kalır. Sipariş önerisinin tedarik ve açık sipariş bağlantısı satın alma aşamasına taşındı.

- Kapsam değişikliği sonrası TypeScript geçti; izole koşuda 1 migration uyumluluk testi ve 48 PostgreSQL regresyon testi geçti. Canlıya yazılmadı.
- Aşama 4 başladı: müşteri hesabında İstanbul tarih aralığı ve Decimal açılış/kapanış bakiyesiyle CSV ekstre. Mağaza/rol kapsamı korunuyor; hedefli PostgreSQL testi gece sınırı, bakiye, formül metni ve mağaza izolasyonunu doğruladı. TypeScript ve hedefli ESLint geçti. Limit/vade/yaşlandırma ve diğer aşamalar açık; bu alt adım migration gerektirmedi.

### Veresiye — ekstre, müşteri özeti ve hatırlatma

- Tarih aralıklı ekstreye yazdırılabilir HTML eklendi; tarayıcıdan PDF kaydedilebilir. CSV ve HTML aynı Decimal hesaplamasını kullanır. PostgreSQL testi başarılı: Türkiye gün sınırı, açılış/kapanış, farklı mağaza reddi, CSV formül ve HTML metin koruması.
- Müşteri hesabında son kayıtlı alışveriş, son tahsilat ve iadeler düşülmeden kayıtlı alışveriş toplamı gösteriliyor. Borçlu aktif müşteriler için düzenlenebilir, kullanıcı tıklamasıyla WhatsApp'ta açılan hatırlatma eklendi; otomatik iletim yok.
- TypeScript ve hedefli ESLint geçti. Migration, canlı veri yazımı ve deploy yok. Tarayıcıda PDF kaydetme/WhatsApp açılışı elle doğrulanmadı.
- ULTIMATE_MASTER.md çalışma alanında bulunamadı; planın özgün ekli talimatı ve bu kayıt kullanıldı. Sıradaki: müşteri limit/vade ayarları, transaction içinde limit politikası ve geçmiş kayıtlar için vade uydurmayan yaşlandırma. SKT/PARTİ/FEFO kapsam dışı.

### Master veresiye ve fiyatlandırma kontrol noktası

- Özgün Ultimate Master talimatı proje kökünde ULTIMATE_MASTER.md olarak kaydedildi. Üst not SKT/PARTİ/FEFO kapsam dışı kararını ve güncel uygulama sınırlarını belirtir.
- Müşteri bazında nullable limit/vade, not/grup ve engelle/onay/uyarı politikası eklendi. Satış transaction'ında müşteri satırı kilitlenir; limit aşımlarında online yetkili açık onayı gerekir veya seçilen politika uygulanır. Offline önizleme tahminidir; sunucu tekrar kontrol eder. Retler çatışma olarak korunur. Vade kredi hareketinde Türkiye takvim günüyle snapshot alınır (offline işlemde sunucuda kaydedilen satış tarihi esas); eski kayıtlara tarih atanmaz. Yaşlandırma bağlı iadeyi satıştan ve kalan kredileri en eski borçtan düşürür. Tarayıcıda özel limit aşımı onay senaryosu ayrıca doğrulanmadı; sunucu yetkisi ve idempotency PostgreSQL testinde doğrulandı.
- 20261218080000_add_customer_credit_terms migration: yedek 2026-12-18T04-52-06-912Z-346ebabe2511 şifreli/arşiv doğrulandı; izole restore ve migration kontrolünde 41 iş tablosunun önceki değerleri değişmedi. Canlıya yalnızca bu migration uygulandı; 37 migration güncel ve checksum doğru, açık kasa 1 ve unique indeks geçerli. Canlı test satışı ve uygulama deployment yapılmadı.
- Fiyat düzenleme önizlemesi: Decimal, KDV hariç satış, brüt marj ve maliyet üzerine oran ayrı; deneme indirimi, düşük marj ve bilinmeyen maliyet gösterimi. Öneri yalnızca kullanıcı seçerse forma aktarılır. Manuel fiyat değişiklikleri ve alış kaynaklı maliyet değişiklikleri aynı transaction içerisinde AuditEvent'e kaydedilir; ürün düzenleme ekranı son 20 olayı gösterir. Eski kayıtlar geriye dönük uydurulmaz.
- Test: 1 migration uyumluluk + 50 PostgreSQL regresyonu, 2 hedefli POS tarayıcı testi, 2 veresiye unit + 1 fiyat unit, TypeScript ve hedefli ESLint geçti. Kampanya, gerçek satışta maliyet/indirim politikası, toplu fiyat ve takip eden Master aşamaları tamamlanmadı. Sıradaki iş: kampanya ve toplu fiyat işlemleri; tedarikçi/açık sipariş bağlantısını satın alma aşamasında tamamla.

### Toplu fiyat ve tedarikçi karşılaştırması

- Ürünler → Toplu fiyat: kategori/alış geçmişi tedarikçisi filtresi, yüzdelik artış/azalış veya hedef marj, yukarı yuvarlama ve 100 ürün sınırı. Salt okunur önizlemeden sonra yetkili onayı ve gerekçe gerekir. Uygulama transaction içinde önizlemeyi yeniden hesaplar; eski önizleme ve tekrar gönderim fiyatı ikinci kez değiştirmez. Fiyat geçmişi aynı transaction içinde yazılır.
- Ürün profilinde tedarikçi karşılaştırması eklendi: her tedarikçinin son karşılaştırılabilir alış satırı, KDV hariç ve temel birim başına. KDV ayrıştırılmamış veya farklı birimli kayıtlar fiyata karıştırılmaz.
- TypeScript ve hedefli ESLint geçti. İzole PostgreSQL: 1 toplu fiyat testi ve 3 paket/tedarikçi testi geçti. Bu değişiklikler için migration, canlı veri yazımı ve deploy yapılmadı.
- Sıradaki: satışta maliyet/indirim politikası, kampanyalar; ardından sipariş taslak/onay/teslim, tedarik süreleri ve açık siparişlerin stok önerisine bağlanması. Tedarikçi karşılaştırması tamamlandı ancak satın alma aşaması bitmedi. SKT/PARTİ/FEFO kapsam dışı.

### Satışta kârlılık — sunucu uyarıları

- Gerçek satış satırında tahsis edilmiş indirim sonrası KDV hariç hasılat, kayıtlı stok değerleme maliyetiyle Decimal üzerinden karşılaştırılır. Zarar, %10 altı marj ve bilinmeyen maliyet ayrıdır; eski alış fiyatı değerleme yerine geçmez. Satış ile aynı transaction içinde denetim izi ve POS'a genel uyarı eklenir. Tekrar isteğinde sonuç kayıtlı satırlardan hesaplanır; yeni denetim kaydı açılmaz.
- İlk regresyonda tekrar isteğinde uyarı eksikti; düzeltildi. Son izole tam koşu: 1 migration uyumluluk ve 51 PostgreSQL testi başarılı; birim test, TypeScript ve hedefli ESLint geçti. Migration veya canlı veri işlemi yok.
- Açık: satış öncesi yetkili onayı ve kampanya kuralları/yönetimi/POS entegrasyonu, ardından satın alma siparişleri. Uyarı akışı satışı engellemez; bunlar tamamlanmış sayılmaz.

### Kampanya altyapısı — satıra özel indirim

- Kesintisiz çalışma kuralı AGENTS.md dosyasına mevcut kurallar korunarak eklendi.
- Ortak satış hesaplayıcısı, ürün bazlı kampanya indirimini ilgili satırda tutar ve manuel indirimi kalan brüt tutarlara dağıtır. Kampanyalar henüz POS veya senkronizasyona bağlanmadı; mevcut satış çağrıları aynı davranışı sürdürür.
- Hedefli birim testi, TypeScript ve ESLint başarılı. Sıradaki iş: kampanya tanım/yönetimi, sunucu kural çözümleme ve POS teklif/snapshot doğrulaması; ardından yetkili maliyet onayı ve satın alma.

### Kampanya altyapısı — kural çözümleyici

- Tarih aralığı, ürün/kategori kapsamı, minimum miktar, yüzde/sabit/3 al 2 öde/ikinci ürün yüzdesi, öncelik, aynı satırda birleştirmeme ve sepet başına kural tavanı için saf Decimal çözümleyici eklendi. Öncelik/tavan dağıtımı deterministik, adet kampanyası ağırlığa uygulanmaz.
- Kural ve satır tutarı birim testleri, TypeScript ve hedefli ESLint geçti. Henüz veri modeli, yönetim, sunucu teklif doğrulaması ve POS bağlantısı yok; canlı POS davranışı değişmedi. Sonraki işlem yönetim ve sunucu teklif entegrasyonudur.

### Kampanya yönetimi ve güvenli migration kontrol noktası

- `20261218090000_add_campaigns` yalnızca yeni Campaign tablosu ve indeks/ilişkileri ekler. Canlı işlem öncesinde şifreli yedek `2026-12-18T10-25-57-806Z-d8bfda78fed2` alındı; izole geri yükleme ve migration karşılaştırmasında 41 mevcut iş tablosunun satır değerleri korundu. Sonrasında migration uygulandı; 38 migration güncel. İş kaydı veya test satışı oluşturulmadı, deployment yapılmadı.
- OWNER/MANAGER için mağaza kapsamlı kampanya taslağı oluşturma ve listeleme eklendi. Kurallar etkin olmayan taslak olarak kaydedilir; geçersiz takvim tarihleri reddedilir. Mevcut POS satışları değiştirilmedi.
- İmzalı kısa süreli kampanya teklifi için ön çalışma eklendi; satış transaction'ına, POS'a, offline kuyruğa veya kampanya etkinleştirmeye henüz bağlanmadı ve uçtan uca doğrulanmadı. Bu nedenle kampanyalar tamamlanmış sayılmaz. Sonraki iş: teklifin ürün/fiyat/kural/tutar ve idempotency açısından transaction içinde yeniden doğrulanması, POS sepet izolasyonu, offline çakışma politikası ve finansal regresyon testleri; ardından satın alma ve diğer Master aşamaları.
- TypeScript ve değişen kampanya dosyalarında ESLint başarılı. Kampanya kuralı ve satış hesaplama birim testleri: 2/2 başarılı. İlk test çağrısı yanlış Vitest yapılandırması nedeniyle test bulamadı; unit yapılandırmasıyla tekrar başarıyla çalıştırıldı. Tarayıcı/POS ve offline kampanya senaryoları henüz test edilmedi.

- Kampanya teklif API'sinde boş/geçersiz ürün satırları güvenli şekilde reddedilecek biçimde doğrulama güçlendirildi. TypeScript ve hedefli ESLint başarılı; teklif hâlâ satışa bağlı veya uçtan uca doğrulanmış değildir.

- Kampanya teklif imzasında hatalı karakter ve bozuk yük reddi güçlendirildi. Yeni hedefli testler mağaza/kullanıcı izolasyonu, süre dolumu, değiştirilmiş imza ve yetersiz anahtarın reddini doğrular. 3 test dosyası / 4 test, TypeScript ve hedefli ESLint başarılı. Satış ve POS entegrasyonu hâlâ açık; kampanyalar etkinleştirilmedi.

- Kampanya teklifi süresi, teklif geçerliyken başlayabilecek sonraki aktif kampanyanın başlangıcını da aşmayacak şekilde sınırlandı. TypeScript, hedefli ESLint ve 4 kampanya birim testi başarılı. POS/satış transaction entegrasyonu, offline doğrulaması ve sonraki Master aşamaları tamamlanmadı.

- Kampanya çözümleyici artık geçersiz kapsam, tür, tarih, oran, miktar veya indirim sınırını reddeder. Hedefli 6 test, TypeScript ve ESLint başarılı. İmzalı teklifin transaction/POS bağlantısı ve ilgili offline/finansal uçtan uca doğrulamalar tamamlanmadı; sonraki görev bunlardır. SKT/PARTİ/FEFO kapsam dışı.

- Kampanya teklif snapshot karşılaştırması boş sepeti, tekrar eden ürün/kampanya kimliklerini ve geçersiz sayısal indirimi reddeder. Hedefli 6 test, TypeScript ve ESLint başarılı. Bu kontrol henüz satış transaction'ına bağlanmadı; POS/offline entegrasyonu ve sonraki Master aşamaları açık.

- Kampanya teklifi oluşturulurken doğrulayıcının kabul etmediği büyüklükte token üretilmesi engellendi; adet bazlı kesirli miktar da reddediliyor. 7 hedefli test, TypeScript ve ESLint başarılı. Entegrasyon hâlâ açık: transaction içinde güncel kuralların ve fiyatların kilitli doğrulanması, POS sepet/snapshot/idempotency ve offline çatışma politikası; ardından izole finansal regresyon ve sonraki Master aşamaları. Gerçek veriye işlem veya deployment yapılmadı.

### Aşama 5 — Kampanya satış entegrasyonu ve doğrulama

- Kampanya yönetimi mağaza kapsamlı taslak oluşturma, düzenleme, etkinleştirme ve devre dışı bırakmayı destekler; yönetim ve satış kayıtlarının denetim izi vardır. POS teklifini aktif sepete bağlayarak IndexedDB'de saklar; ödeme, indirim sonrası KDV özeti ve kalıcı satış denemesi aynı tutarı kullanır.
- Satış transaction'ı imzayı, mağaza/personel kapsamını, güncel fiyatı, kapsamı, miktarı, indirim kurallarını ve finansal snapshot'ı tekrar kontrol eder. Satır indirimleri, KDV, iade ve muhasebe mevcut hesaplayıcı ve yevmiye yollarını kullanır. Kampanyayla maliyet altına düşen satış, online OWNER/MANAGER açık onayı olmadan kaydedilmez. Kampanyasız kârlılık uyarıları önceki davranışta kalır.
- Offline satış yalnızca önceden alınmış ve süresi geçmemiş sepet teklifini kullanabilir. Sunucu senkronizasyonda teklif artık geçerli değilse/kurallar değişmişse veya yetkili onayı gerekiyorsa çakışma döndürür; kuyruk ve özgün tutar korunur. Teklif en fazla 60 saniyeliktir, kampanya sınırında daha kısa olabilir. Uzun kesintilerde yeni kampanya teklifi üretilmez. Kesinleşmiş satışın idempotent tekrarı teklif sonradan değişse de önceki sonucu döndürür.
- Doğrulama: TypeScript, hedefli ESLint, 29 birim testi, 1 migration uyumluluk testi ve 54 izole PostgreSQL senaryosu geçti. 15 offline Chromium testi geçti; son KDV görünümü değişikliği için hedefli POS senaryosu yeniden geçti. İzole ayarlarla Next.js production build geçti; mevcut yedekleme modülünde dosya izleme uyarıları var. Bu adımda yeni migration, canlı veri yazımı veya deployment yok.

### Aşama 6 — Tedarikçi ekstresi

- Tedarikçi detayına tarih aralıklı CSV ekstre eklendi. Türkiye gün sınırı, Decimal açılış/kapanış borcu, mağaza izolasyonu ve CSV formül koruması izole PostgreSQL testinde doğrulandı. Müşteri ve tedarikçi ekstreleri tarih ve CSV güvenliğini ortak kullanır.
- Satın alma sipariş taslağı/onayı, kısmi/tam teslim ve iptal, teslim süresi, tedarikçi iadesi ve akıllı stok önerilerine açık sipariş bağlantısı hâlâ açık. Sonraki çalışma, gerçek alış transaction'ına idempotent teslim bağlayarak siparişleri tamamlamak ve ardından diğer Master aşamalarını doğrulamaktır. SKT/PARTİ/FEFO kapsam dışı.

### Aşama 6 — Siparişten teslim formu

- Önceki nottan farklı olarak taslak, onay, iptal, alışla teslim ve stok önerisinde açık sipariş hesabı çalışma ağacında mevcut. Bu turda teslim formuna yalnızca kalan, aktif ve birimi eşleşen kalemlerin aktarımı, kaldırma/geri ekleme ve ambalaj dahil temel miktar sınırı eklendi. KDV kullanıcı tarafından girilir. Sunucu kontrolü korunur.
- 31 birim testi (2 yeni), TypeScript ve hedefli ESLint geçti. Tarayıcı ve izole PostgreSQL doğrulaması, sipariş migration durumunun kontrolü ve tedarikçi iadesi açık. Bu turda canlı veriye yazılmadı.

### Aşama 6 — Tekrar teslim, performans ve iade hesabı

- Aynı sipariş için aynı numaralı faturanın farklı işlem anahtarıyla ikinci kez kaydı sipariş kilidi altında reddedilir. Aynı anahtarın paralel tekrarları önceki sonucu alır. İzole Prisma Dev üzerinde sipariş migration dahil 1 uyumluluk + 58 entegrasyon testi geçti. pg eşzamanlı sorgu deprecation uyarısı var. Canlı migration durumu bu testten çıkarılamaz.
- Tedarikçi detayında son 100 tamamlanan sipariş için onaydan son fatura kaydına ortalama süre ve İstanbul gününe göre zamanında kaydedilenler gösterilir. Fiziksel teslim zamanı değildir.
- İade hesaplayıcısı orijinal net tutar ve KDV'yi kümülatif miktardan paylaştırır. 35 birim testi, TypeScript ve hedefli ESLint geçti. İade belge/işlem entegrasyonu, stok değerlemesi, cari/yevmiye, tarayıcı ve finansal regresyon açık. Aşama 6 tamamlanmadı; 7–14 açık. Canlı veri yazımı ve deploy yok.

### Aşama 6 — Tedarikçi iadesi ve doğrulama

- Tedarikçi detayında alış satırı başına iade belge no ve temel miktar girilir. Aynı satır/belge tekrarı aynı miktarla idempotent, farklı miktarla reddedilir. Satırlar ayrı işlemlerdir. Kasaya ödeme girilmez; borcu aşan tutar alacak olarak gösterilir. Kaynak kesinleşmiş fiş ve KDV ayrımı gerekir.
- Ortak mağaza kilidi altında tek transaction: ortalama maliyetli stok çıkışı, cari hareket, 320 borç, 153 ve 391 alacak, 621 maliyet farkı, audit. Bu hesap eşlemesi uygulama politikasıdır; mali müşavir onayı iddiası yok. CSV ekstre iadeyi ödemeden ayırır.
- 20261218130000_supplier_returns yalnızca izole ortamda uygulandı. Güncel yedek, izole geri yükleme/veri karşılaştırması ve canlı migration kontrolü olmadan yeni sürüm canlıya alınmamalı. Canlıya yazılmadı.
- 1 migration + 59 entegrasyon testi geçti: muhasebe hesabı kapalıyken geri alma, yetki/mağaza, paralel tekrar, kısmi/tam iade, tutarlar, fazla iade reddi. Yerel PostgreSQL 18 ve ayrı Next kopyasında Chromium testi geçti (5 sipariş, 3 teslim, kalan iptal, 1 iade, 24 TL bakiye). İlk denemede mevcut dev sunucusu kilidi vardı; çalışan sunucu durdurulmadı. Tekrar: node scripts/test-procurement.mjs.

### Aşama 7–14 — 18 Aralık 2026 son doğrulama

- 37 birim, 1 migration, 61 entegrasyon, 16 offline Chromium ve 1 izole uçtan uca senaryo geçti. Prisma validate, ESLint --quiet ve TypeScript başarılı. semver 6.3.2 sonrası üretim bağımlılık taraması temiz; izole webpack derlemesi yeniden geçti (32/32).
- Canlı 39 migration doğrulandı. 22:23 UTC şifreli yedekten izole PostgreSQL 18 üzerinde supplier_returns ve monthly_plans uygulandı; 45 iş tablosunun önceki verileri korundu. Enum eklemesi doğrudan geri alınamaz; canlıya uygulanmadı. Yeni sürümü eski şemayla açmayın.
- Rapor ve kılavuz: 0f977ea. Önceden değişmiş dosyalar dahil çalışma ağacı test edildi; commit'ler tek başına sürüm değildir. Açık donanım, kurtarma, güvenlik ve kabul kontrolleri raporda. Push/deploy yok.

### Arayüz yenileme

POS düzeltmesi: Değişmemiş sepetin ikinci sekmede açılması artık kayıt sürümünü artırmıyor. Belirsiz satış tekrar gönderilirken zaten kalıcı olan taslak yeniden yazılmıyor; aynı işlem kimliği ve mevcut sekmeler arası satış kilidi korunuyor. İzole PostgreSQL üzerinde 3 kabul testi geçti: yanıtı kaybolan nakit satışın iki sekmede tek kaydı, nakit + kart bölüşümü ve iki parola sıfırlama senaryosu. 16 offline Chromium testi tekrar geçti. Tek başına kart ve online veresiye tarayıcı senaryoları açık.

19 Aralık: 16 offline Chromium testi geçti. Yerel PostgreSQL çalıştırıcısı artık seçilen Playwright paketini de çalıştırıyor. Kabul testi, kaldırılmış cihaz eşleştirmesi yerine POS yönlendirmesini ve mobil gezinmenin dialog rolünü doğruluyor. İki parola sıfırlama senaryosu geçti. Online POS senaryosu, yanıtı kaybedilen nakit satışın yeniden doğrulamasında POST gönderilmeyip “Satış güvenli biçimde kaydedilemedi; sunucuya gönderilmedi.” uyarısı alınması nedeniyle açık; çoklu ödeme adımına ulaşılmadı. Canlıya yazım yapılmadı.

[İlerleme](UI_MASTER_PROGRESS.md) · [Testler ve açık işler](UI_MASTER_REPORT.md). 43 yol denetlendi. Canlı veri yazımı ve deployment yok.

### Akıllı Asistan V1 — tamamlandı; canlı yayın bekliyor

- [Asistan ekranı](src/app/(workspace)/smart-assistant/page.tsx), [analiz modülleri](src/lib/smart-assistant/) ve gösterge paneli özeti gerçek mağaza kayıtlarını kullanır. Harici AI/API, yeni bağımlılık, worker ve abonelik yok. POS satış ve offline senkronizasyon yolları değiştirilmedi.
- Tarih filtresi İstanbul gün sınırlarını kullanır. Brüt kâr eksik maliyetle gösterilmez; KDV hariç net satış mevcut muhasebe/legacy hesaplayıcısından gelir. İsteğe bağlı ürün marj analizi satır verisidir. Cari görünüm pozitif ticari bakiyeyi ve kredi sınırını gösterir, gecikme veya avans sınıflandırması yapmaz. Nakit tahmini yalnızca kayıtlı nakit hareketlerinden, 7 tamamlanmış gün üzerinde iki aday yöntem sınanarak üretilir; kart, açılış nakdi ve gelecek ödeme yükümlülükleri tahmine dahil değildir.
- İsteğe bağlı satış incelemesi iadeleri ödeme kırılımından düşer, karma ödemeleri kayıtlı bileşenlerinden okur ve son 7/30 tamamlanmış günü aynı uzunluktaki önceki dönemle kıyaslar. Yüzdesel değişim için önceki net satış pozitif olmalıdır. Ayrıştırılamayan eski çoklu ödemelerin kart payı bilinmiyor olarak belirtilir.
- Gider sapması incelemesi, dünkü kayıtlı gideri aynı kapsamdaki son 30 günün gider kaydı olan günlerinin ortanca ve ortanca mutlak sapmasıyla karşılaştırır. En az 14 karşılaştırma günü ve sıfırdan farklı sapma gerekir; uyarı tek başına hata kanıtı değildir.
- Asistan ilk 8 kritik üründe kayıtlı satış hızı ve stok karşılama süresini gösterir. Tedarik süresi ve güvenlik stoğu girildiğinde mevcut açık sipariş mantığıyla taslak bağlantısı oluşturur. Son 90 günün karşılaştırılabilir fatura satırlarından KDV hariç tahmini maliyet, geçmişteki en uygun tedarikçi, son birim maliyet artışı ve isteğe bağlı bütçeye sığan kalemleri gösterir. Bu bir fiyat teklifi veya otomatik sipariş değildir. Stoksuz günler satış hızından ayrıştırılmadığı için gösterilen hız gerçek talep tahmini değildir.
- [Türkçe soru motoru](src/lib/smart-assistant/conversation.ts) izinli handler’larla çalışır. Kasa, cari, stok, gider, ciro ve brüt kâr gibi desteklenen sorulara yanıt verir; desteklenmeyen soruyu tahmin etmez. Her action mağaza kapsamını oturumdan alır. OWNER ve MANAGER erişebilir; CASHIER bu sürümde asistan analizi görmez. Ayar yazma yalnız OWNER.
- Satın alma sorusu ekranla aynı hesaplayıcıyı kullanır; Türkçe TL binlik ve ondalık biçimlerini destekler. Kayıtlı tedarik ve güvenlik stoğu varsayımları yoksa cevap miktar üretmez. Bütçe hedefi KDV hariçtir ve plan kritik stok sırasıyla tam teklif kalemlerini bütçeye dahil eder; küresel optimizasyon değildir.
- [Ek migration](prisma/migrations/20261221000000_smart_assistant_preferences/migration.sql), ayarlar ve öneri durumları için iki yeni tablo ekler. Okundu, 24 saat ertele ve 30 gün gizle kullanıcı/mağaza bazlıdır; ölçülen sayı değişirse uyarı yeniden görünür. Anahtar kümesi sınırlı, satırlar kullanıcı/mağaza silinince kaldırılır. Canlıya migration, push veya deploy yapılmadı; yayınlanacaksa önce onaylı migration ile iki tablo oluşturulmalıdır.
- Doğrulama: Prisma validate/generate, TypeScript, ESLint (yalnız tarayıcı çıktıları hariç), izole Next production build, 49 birim, 1 migration uyumluluk, 71 PostgreSQL entegrasyon, 6 Chromium kabul ve 16 offline Chromium testi geçti. Entegrasyonda 1 koşullu ve E2E’de 1 emekli senaryo atlandı. İlk varsayılan yerel Prisma Dev koşusunda mevcut dashboard sorgusunda PostgreSQL portal hatası görüldü; gerçek izole PostgreSQL koşusu geçti. İlk eşzamanlı tarayıcı koşularında ortak çıktı klasörü çakıştı; çıktı yolları ayrılarak yeniden doğrulandı. Build’de mevcut yedekleme dosya izleme uyarıları var.
- V1 mevcut haliyle kabul edildi. Kalan kapsam [V2 geliştirme listesine](ULTIMATE_MASTER.md#133-akıllı-bakkal-asistanı) taşındı. Bu karar üretim onayı değildir. Önceki 10 kasalı POS tarayıcı performans hedefi bağımsız bir kabul maddesi olarak açık kalır.
- 21 Aralık: canlı Supabase salt okunur kontrolde 44 migration tamamlanmış, checksum'lar eşleşiyor ve bekleyen tek migration V1 asistan tabloları. [Canlı yayın hazırlığı](PRODUCTION_DEPLOYMENT_CHECKLIST.md#akıllı-asistan-v1--onay-bekleyen-yayın-hazırlığı) kaydedildi. Bu turda yeni kod, geniş test, canlı yazım, GitHub push veya deploy yok.

### Akıllı Asistan V2 — yerel geliştirme

- Sekiz bölümlü kompakt asistan görünümü ve skeleton; günlük net satış/brüt kâr ve dünün aynı saatine kadar satış, öneri önceliği ve hesap açıklamaları. Sağlık göstergesi yalnızca ölçülebilen stok, kârlılık ve limit kapsamındaki pozitif müşteri bakiyesi bileşenlerinden eşit ağırlıklı kısmi puan üretir.
- Geçmiş maliyetle kârlılık sıralaması ve bağlantılı Türkçe sohbet tablosu; stok planında haftalık kayıtlı satış ve tedarikçi bazında bütçeye uyan özetler. Sepet birlikteliği en yeni 500 iadesiz satıştan, 20 satır sınırı ve asgari örneklemle destek/güven/lift gösterir; kampanya etkinleştirmez.
- Pozitif bakiyeli müşteri örnekleminde mevcut yaşlandırma hesabıyla gecikmiş alacaklar. Nakit hareketi geçmişi yeterliyse 7/15/30 günlük senaryo, iki ayrı geçmiş dönemle doğrulanan hata aralığıyla gösterilir; belge vadeleri ve kart hareketleri dahil değildir.
- Kârlılık tablosundaki bilinen maliyetli ürünler için sabit satış miktarıyla yüzde fiyat/maliyet senaryosu var. Satış tepkisi tahmin edilmez ve hiçbir fiyat değişmez.
- Doğrulama: Prisma validate, TypeScript, hedefli ESLint, 9 odaklı birim testi ve izole üretim derlemesi geçti. Odaklı Chromium senaryosu mobil/masaüstü gezinme, fiyat senaryosu, yetersiz veri durumları, rol ve mağaza izolasyonunu doğruladı; ekran görüntüleri yalnızca izole test verisi içerir. Mevcut yedekleme modülü derleme izleme uyarıları devam ediyor.
- Açık: eksiksiz altı bileşenli sağlık skoru, stoksuz günleri ayrıştıran talep tahmini ve ABC/XYZ, kapsamlı satış/kategori analizi, tedarikçi belge vadeleri ve mahsuplar, ürün adıyla sohbetten fiyat senaryosu, kampanya fiyat/başa baş senaryoları, takip sorusu bağlamı, kapsamlı anomali kuralları ve güvenli TTL cache. Yeni bağımlılık, migration veya canlı işlem yok.

### Akıllı Asistan V2 Final Master — yerel devam

- Sohbet: oturum içi ve sınırlı bağlamla bütçe değiştirme, en acil kalemleri sınırlandırma, tedarikçiye göre gruplama ve mali sorularda dönem değiştirme. Türkçe TL ve binlik ayracı; en çok 93 günlük doğrulanmış ISO tarih aralığı. Cevap verileri yeniden yetkilendirilerek hesaplanır; istemciden kayıt kimliği veya finansal sonuç güvenilir kabul edilmez. Kopyalama, Enter/Shift+Enter, yeniden deneme ve yeni sohbet var; kalıcı sohbet saklanmaz.
- Stok: kritik önizlemede tek ürüne, stok hareketi zincirine ve güncel bakiyeye bağlı 7/14/30 günlük talep tahmini. Kısmen dahi stoksuz kalınan günler dahil edilmez. En az 21 kullanılabilir gün ve satış gerekir; iki yöntem yedi geçmiş gözlemle karşılaştırılır. Kayıtlı pozitif stok değerine göre sermaye ABC, stoklu gün talep değişkenliğine göre XYZ. Tüm katalogda sürekli tahmin veya geçmişte kaydedilmemiş stok hareketlerinin onarımı yok.
- Tedarikçi: mevcut ödeme/iade/mahsup hareketleriyle cari bakiye uzlaşan en yüksek borçlu 20 hesapta geciken ve yaklaşan belge vadeleri. Belgeye dağıtılmamış hareket varsa açık vade üretilmez. Belgeli pozisyonlar ters kayıtlar düşülerek, gelir ve giderlerden ayrı sunulur. Son 90 tamamlanmış günde kayıtlı fatura hacmi ve tedarikçi payı gösterilir.
- Müşteri portföyü: en yüksek açık ticari bakiyeler, son 30 tamamlanmış günün müşteriye bağlı satışları ve sepet ortalaması; kayıtlı tahsilat satıştan ayrı gösterilir.
- Yönetici özeti: aynı saat kıyası, fiş sayısı, brüt sepet ortalaması ve dinamik stok aksiyonu. Satış fiş yoğunluğu ve gün bazında indirim; olağan dışı satış hacmi için aynı haftanın günüyle karşılaştırılan istatistiksel sinyal. Kısmi sağlık göstergesine satış kıyası ve kasa kapanış disiplini eklendi; ödeme gücü puanı uydurulmaz.
- Satın alma: stok yokluğu ve normalize karşılama gününe göre öncelik, KDV hariç kalan bütçe ve alış tarihi. Senaryoda fiyat/maliyet/miktar varsayımları ile önceki brüt kârı koruyan göreli satış miktarı; sipariş veya kampanya otomatik oluşmaz. Sepet birlikteliğinde maksimum 24 kayıtlı süreç içi TTL, mağaza ve rol kapsamı; her istekte seçili sepet kimlikleri doğrulanır, başka finansal hesaplarda önbellek kullanılmaz.
- Tamamlanmadı: bütün katalogda stok devir/yaşlandırma ve talep planı, kapsamlı kategori ve kampanya geçmişi, belge bazlı tam tahsilat/borç senaryoları ve bilanço likiditesi, isim/kategori/müşteri odaklı açık uçlu Türkçe bağlam, tam sağlık puanı, ek anomali türleri ve diğer analizler için önbellek. 20.000 ürün/10 kasa sorunu yeniden test edilmedi ve çözüldü sayılmadı. Canlı işlem, migration, ücretli servis ve harici AI API yok.
- Doğrulama: Prisma validate, TypeScript, hedefli ESLint, 11 odaklı birim testi ve izole üretim derlemesi geçti. Odaklı Chromium senaryosu pozitif stok tahmini, bağlı tedarikçi vadesi, müşteri portföyü, sohbet takibi ve sıfırlama, rol/mağaza izolasyonu, masaüstü ve 390 px mobil açık/koyu tema kontrollerini geçti. Mevcut yedekleme modülü izleme uyarıları devam ediyor.

### Akıllı Asistan V3 — yerel teslim

**Tamamlanan**

- Günlük yönetici özeti, kritik stok ihtiyacını ve satın alma kararını birlikte sunar. Sınırlı aday kümesinde düşük bütçeli kritik, dengeli ve daha geniş kapsama planları karşılaştırılır. KDV hariç alış bütçesi ve KDV dahil kasa sınırı bağımsızdır. Geçmiş fatura fiyatı tarih ve kaynakla gösterilir; KDV bilinmiyorsa kasa sınırı etkin planda kalem kullanılamaz.
- Kasa senaryosu açık kasanın beklenen nakdinden belirlenen rezervi, uzlaştırılabilen gecikmiş ve 30 günlük tedarikçi ödemelerini ve kullanıcının girdiği diğer ödemeleri düşer. Banka/POS ve beklenen tahsilatlar kullanılabilir nakit sayılmaz. Mağaza bazında plan başına bütçe ve minimum rezerv ayarı kaydedilebilir.
- Tedarikçi bazında düzenlenebilir taslak önizlemesi mevcut sipariş formuna açılır. Taslak yalnızca yetkili kullanıcının açık kaydetme işlemiyle oluşur; sipariş onayı ayrı kalır. Asistan kaynaklı taslak ve sonraki sipariş/teslim alma durumu kayıtlardan izlenir.
- Türkçe sohbet günlük öncelik, sipariş, bütçe, planın tüm miktarlarını açık yüzdeyle değiştirme ve taslak önizlemesi adımlarını destekler. Ekran ve sohbet aynı satın alma hesaplayıcısını kullanır; kasa sınırı senaryosu ekranda uygulanır.
- İhtiyaç anında ürün araması ve tek ürün tahmini, açık sipariş/stok pozisyonu, alımı erteleme ve yapılandırılmış minimumun üzerindeki stok için inceleme, 1/7/30 günlük iş takvimi ve öneri karar geçmişi gösterilir.

**Kısmi ve açık**

- Katalog genelinde toplu tahmin, mevsimsel tahmin ve stoksuzluk olasılığı tamamlanmadı. Karşılanamayabilecek talep senaryodur; fiilî ciro/kâr kaybı değildir. Tedarikçi minimum sipariş ve paket kuralları ile EOQ için güvenilir girdi yok; uygulanmaz. Fazla stok eşiği bir inceleme sinyalidir; ölü stok, iade ve sermaye maliyetini birleştiren değerlendirme değildir.
- Tam nakit/vade projeksiyonu (banka, POS ve müşteriler), genişletilmiş kampanya ölçümü, tüm sağlık puanı boyutları, V2'nin açık analiz kalemleri, tam mağaza hedefleri ve olay bazlı ortak önbellek tamamlanmadı. Sipariş sonucu kayıtlardan gözlemlenir; öneriye nedensel fayda atfedilmez ve analitik model kendini eğitmez. İsim bazlı kapsamlı konuşma ve çoklu niyet desteği açık.
- Yeni bağımlılık, ücretli servis, harici AI API veya worker yok. POS yolu değiştirilmedi. 20.000 ürün/10 kasa performans sorunu test edilmedi veya çözülmüş sayılmadı. V3 migration'ı yalnızca iki isteğe bağlı ayar ve negatif değeri engelleyen kontroller ekler; izole PostgreSQL dışında çalıştırılmadı. Canlı işlem, push veya deploy yapılmadı.
- Doğrulama: Prisma validate, TypeScript, hedefli ESLint, 17 odaklı birim testi ve izole üretim derlemesi geçti. İzole Chromium senaryosu kasa sınırı, onaydan önce yazmayan taslak önizlemesi, açık onayla oluşan DRAFT ve denetim izi, değişmeyen stok, vadeler, sohbet, rol/mağaza izolasyonu ve masaüstü ile mobil açık/koyu temayı doğruladı. Ekran görüntülerinde yalnızca test verisi vardır. Derlemede mevcut yedekleme modülü izleme uyarıları, geliştirme tarayıcısında engelleyici olmayan hydration uyarıları görüldü.

### Akıllı Asistan V3 — Final Intelligence Completion

**Teslim edilen**

- Aktif katalog, filtrelenebilir altı ürünlük gruplar hâlinde değerlendirilir. Doğrulanmış stoklu günler üzerinden 7/14/30 günlük talep, tarihsel tahmin–gerçekleşen farkı, stok karşılama süresi, fazla/ölü stok sinyalleri ve açık siparişlerin etkisi gösterilir. Yeterli ve tutarlı geçmiş yoksa tahmin gösterilmez. İncelenen grubun sipariş ihtiyacı aynı bütçe/nakit karar motoruna girer.
- Aktif muhasebenin kesinleşmiş 100/102/108 bakiyeleri ayrılır. Defter kasası ile açık kasa tahmini toplanmaz; bankaya geçen POS zaten banka bakiyesindedir. 7/15/30 günlük görünüm belgeli borçları, mahsup/ödeme sonrası belgeli alacakları ve aylık planda kalan düzenli sabit gider bütçesini ayrı gösterir. Rezervli satın alma ekranı ve sohbet, belgeli ödemeler ve gider bütçesini düşer; beklenti hâlindeki tahsilatı kullanılabilir nakde eklemez.
- Günlük özet satın alma öncesi vade kontrolünü ve en fazla üç öncelikli aksiyonu neden, zaman ve riskle gösterir. Gösterge panelinde yalnızca yetkili kullanıcıya güncel stok/vade sinyali gösterilir. Görevler mevcut kullanıcı/mağaza hafızasında takibe alınabilir, ertelenebilir veya kanıt değişene kadar reddedilebilir. Asistan kaynaklı siparişlerde öneri, sipariş ve teslim miktarları karşılaştırılır.
- Kampanya incelemesi fazla stok, birlikte satış/paket adayları ve mevcut indirim, marj, başa baş senaryosunu birbirine bağlar. Son 90 günde bitmiş en fazla üç uygun kampanya için eşit süreli önceki dönemle gerçekleşen net satış ve bilinen brüt kâr kıyaslanır. Sonuçta nedensellik iddia edilmez.

**Gerçek sınırlar**

- Katalog otomatik toplu taranmaz; kullanıcı gruplar arasında ilerler. Geçmiş doğrulama, bilinen stoklu gözlemler üzerindeki geriye dönük testtir; yayımlanmış tahminleri gün gün saklayan bir model değildir. Mevsimsellik, tedarikçi minimum siparişleri ve ekonomik sipariş maliyeti veri eksikliği nedeniyle uygulanmaz.
- Banka defter bakiyesi banka ekstresi/serbest bakiye garantisi değildir; POS valör programı yoktur. Belgeli vadeler sınırlı cari örneklemi kapsar; belgesiz/geçmiş bakiyeler otomatik finansal takvime dönüştürülmez. Giderde yalnızca kaydedilmiş ilgili aylardaki sabit ve tekrarlayan bütçe kullanılır, kesin ödeme günü yoktur. Eksik kapsam uyarısı gösterilir.
- Satış satırlarında kampanya kimliği tutulmadığından sonuç ürün/kategori ve tarih karşılaştırmasıdır; kesin kampanya uygulaması veya artış atfı ölçülmez. Paket adayı öneri olarak kalır. Sipariş/teslim, gerçek kayıtlardan izlenir; kayıtla ilişkilendirilemeyen görevler otomatik tamamlandı sayılmaz.
- Yeni bağımlılık, şema migration'ı, ücretli servis, harici AI API, polling, cron veya worker yok. POS satış yolu değiştirilmedi. 20.000 ürün/10 kasa stres testi çalıştırılmadı ve bilinen performans sorunu çözülmüş sayılmadı. Canlı veri yazımı, push ve deploy yok.
- Doğrulama: Prisma validate, TypeScript, hedefli ESLint, 20 birim testi ve izole üretim derlemesi geçti. Odaklı Chromium senaryosu 7/15/30 günlük belgeli ödeme, katalog tahmini ve mağaza izolasyonu, kasa sınırı, onaylı taslak ve değişmeyen stok, rol erişimi, masaüstü ve 390 px mobil açık/koyu temayı doğruladı. Ekran görüntüleri yalnızca izole test mağazasını içerir. Mevcut yedekleme modülü derleme izleme uyarıları değişmedi.

### Akıllı Asistan V3 — çalışma alanı tasarımı

- Önceki eş öncelikli kart akışının yerini kısa, mağaza ve kullanıcı bağlamına uygun karşılama, ilk karar, öne çıkan görevler, ayrı sohbet alanı ve geniş ekranda kapatılabilir işletme bağlamı aldı. Global uygulama kabuğu ve mevcut bölüm adresleri korundu.
- Sohbet yanıtları ve kullanıcı soruları ayrıştırıldı; sayısal tablolar, işlem bağlantıları, bağlama göre sorular ve otomatik büyüyen klavye uyumlu yazma alanı aynı konuşma akışında sunuluyor. Gerçek ağ durumu, yeniden deneme ve kopyalama korunuyor.
- Satın alma alternatifleri ortak bir maliyet hiyerarşisiyle karşılaştırılıyor. Tedarikçi grupları ve taslak inceleme formunda ürün/miktar düzenleme korunuyor; taslak ve sipariş onayı ayrı. Finans kartları 7/15/30 günlük belgeli ve beklenen hareketleri TL tutarlarıyla ve ortak ölçekle gösteriyor. Görev ve katalog satırları daha kompakt; mevcut erteleme, reddetme, tahmin ve detay işlemleri korunuyor.
- Değişiklik arayüzle sınırlı. Muhasebe, finans, stok ve satış hesapları, sunucu işlemleri, rol/mağaza yetkileri, şema ve üretim verisi değişmedi. Yeni paket, harici AI API, ücretli servis, push veya deploy yok. 20.000 ürün/10 kasa performans sorunu çözülmüş sayılmadı.
- Doğrulama: TypeScript, hedefli ESLint, izole production build ve Chromium akışı geçti. 320/375/390/768/1024/1440/1920 px yatay taşma kontrolü ile navigasyon, sohbet, satın alma, taslak, stok, finans ve rol/mağaza erişimi doğrulandı. Masaüstü, mobil açık/koyu tema ve iş akışı ekran görüntüleri izole test mağazasından alındı. Mevcut yedekleme modülü izleme uyarıları değişmedi.

### Akıllı Bakkal Intelligence — Signature Edition

- 231506d tarayıcı karşılaştırmasında bölüm şeridi ve benzer ağırlıktaki kartlar ilk ekranı dolduruyor; nakit, karar ve sohbet birlikte görünmüyordu. Yeni kompozisyon orman yeşili karar brifingini, düzenli veri çizgileri olan karar masasını ve hemen erişilebilen soru alanını ortak bir yüzeyde birleştiriyor. Tercih edilen sipariş yoksa plan uydurulmuyor.
- 1440 px görünümünde ana çalışma alanı ile kapatılabilir bağlam paneli yan yana; mobilde ana karar, yazma alanı ve görev listesi doğal sırasıyla tek kolonda. İlk görsel turdan sonra masaüstü bölüm şeridinin kırpılması giderildi, mobilde soru alanı görev listesinin önüne alındı ve karar brifinginden satın alma geçişi eklendi.
- Satın alma alternatiflerinde dengeli plan ve maliyet sınırları görünür. Ürünlerde stok, açık sipariş, kayıtlı hız, miktar ve tarihsel maliyet detayları korunuyor. Taslak önizlemesi mevcut hesaplayıcıdan gelen ilk öneri tutarını gösterir; düzenlenen miktarlar için fiyat teklifi veya güncel toplam iddiası yoktur.
- Nakit konumu; başlangıç tutarını, belgeli ödemelerden sonraki konumu, gider/tahsilat senaryosunu ve varsa rezervi ayrı işaretler ve TL değerleriyle gösterir. Veri yoksa grafik çizilmez. Sohbetin gerçek yanıt, veri tablosu, kopyalama, yeniden deneme ve takip soruları korunur.
- Analiz, muhasebe ve işlem onay mantığı değişmedi; migration, canlı veri yazımı, push, deploy, ücretli servis veya harici AI API yok. Bilinen 10 kasa performans sorunu çözülmüş sayılmadı.
- Doğrulama: TypeScript, hedefli lint, izole production build ve Chromium geçti. Nakit grafiğinde kayıtlı başlangıç ve belgeli ödeme, sipariş önizlemesi/onayı, sohbet, rol/mağaza izolasyonu ve 320–1920 px yatay taşma kontrol edildi. Önce/sonra ekran görüntüleri aynı masaüstü ve mobil genişliklerinde; ayrıca 1440 × 900 açık/koyu, sohbet, satın alma, taslak ve finans kaydedildi. Yedekleme modülüne ait mevcut derleme izleme uyarıları değişmedi.

### 22 Aralık 2026 — ürün aktarımı doğrulaması

- Ürün aktarımındaki mevcut çalışma ağacı geliştirmesi korunarak yeni ürünler için mağaza kategorisi seçimi ve mevcut barkodları değiştirmeden yalnızca yeni ürün ekleme seçeneği doğrulandı.
- `tests/integration/commerce.integration.test.ts` içine izole PostgreSQL senaryosu eklendi: mevcut ürün adı/stoku korunuyor, yeni ürün seçilen kategoriye bağlanıyor ve sıfır stokla oluşuyor.
- TypeScript ve hedefli ESLint başarılı. Migration, canlı veri yazımı ve deployment yapılmadı. Tam PostgreSQL paketinde 71/72 commerce testi geçti; mevcut dashboard testi Prisma Dev üzerinde tekrarlanabilir `portal "" does not exist` bağlantı hatasıyla kaldı. Bu test altyapısı uyarısı yeni ürün aktarımı senaryosunu etkilemedi.

### 22 Aralık 2026 — Multi-Agent kritik onarım sprinti

- Taban `6cf271e`, orkestrasyon `8e969c8`. Security/DevOps ve Backend/Finans ajanları ayrı worktree'lerde çalıştı. Üçüncü ajan Asistan keşfini salt okunur yürüttü, ardından iki uygulama değişikliğinin bağımsız diff denetiminde engelleyici bulgu bildirmedi. Orkestratör birleşik testleri ayrıca çalıştırdı.
- **REL-01 — `363ee6a`, `d7fa8cd`:** Web sayfasının dinamik yerel yedek I/O'su arşiv/yazma modülünü trace'e çekiyordu. Yerel sayfa yalnızca metaveri okuyor; Vercel operatör dosya alanına erişmiyor. Trace ve [Vercel yükleme dışlamaları](./.vercelignore), normal build'in [yayın kapısıyla](./scripts/check-backup-traces.mjs) tamamlandı. Pilot 9 uyarı ve sentetik eşleşmeden birleşik Turbopack derlemesinde 0 yedek uyarısı ve 68 manifestte 0 sentetik eşleşmeye inildi (yedi sahte girdi). Yapay public yedeği kapıyı kasıtlı olarak düşürdü; temiz kontrolde kapı tekrar geçti. İzole PostgreSQL geri yükleme ve 30 günlük saklama provası geçti. Gerçek yedek okunmadı veya taşınmadı; Vercel hosted çıktı ve geçmiş deployment sızıntısı doğrulanmadı.
- **FIN-01 — `27693cd`:** Önceki sürümde başarılı commit ve kayıp HTTP yanıtından sonra sayfa yenilenince aynı alış iki kez kaydedildi. Düzeltme, yalnızca bekleyen anahtarı kullanıcı/mağaza bazlı aynı sekmede korur ve sunucuda zorunlu tutar. Aldığı başarı kanıtı anahtarla eşleşmeden anahtarı otomatik temizlemez; farklı içerikle aynı anahtar reddedilir. Çift tıklama, eşzamanlı istek, commit öncesi timeout, kayıp yanıt/bağlantı, yenileme, aynı sekmede tekrar giriş, rollback sonrası retry, farklı içerik ve mağaza ayrımı izole testlerde kapsandı. Yeniden denemede 1 alış, +3 adet / ₺30 stok değeri, ₺27 cari borç, −₺9 kasa, sıfır yevmiye farkı. Ayrı başlatılan aynı içerik ikinci alışa izin verir: iki anahtar / bir içerik izi, +6 adet, ₺54 cari, −₺18 kasa ve sıfır yevmiye farkı. Yeni cihaz/sekme veya temizlenen tarayıcı verileri için otomatik kurtarma yok.
- **Kalite kapıları:** Tip kontrolü, hedefli ESLint, Prisma validate ve Git diff geçti. Birim 58/58; birleşik izole PostgreSQL 72 geçti, 1 atlandı (önce 70 geçti, 1 atlandı, iki eski Signature etiket beklentisi başarısızdı; yeni beklentiler etiket ve doğru tutarı birlikte denetliyor). İzole birleşik Chromium 6/6; çift tıklama ve commit öncesi mutabakat eklenen son alış testi ayrıca 1/1 geçti. Satış kurtarma, satın alma, rol ve mağaza izolasyonu dahil.
- **Sonraki işler:** [Yedi pilot kartının güncel durumu ve finansal kardeş riskler](./.agents/pilot-backlog.md) kaydedildi. [Akıllı Asistan V4 görev paketi](./.agents/smart-assistant-v4-discovery.md): izole tanı 1/1; Okudum ve Ertele yazdı, Reddet ve Takibe al iki ayrı veritabanı kısıtı nedeniyle HTTP 500. V4 uygulanmadı. Yayın kararı kapsam dışı: birleştirilmiş yerel kapılar geçti, hosted doğrulama ve diğer bilinen açıklar kalıyor. Canlı veri yazımı, production migration, push, deploy veya ek maliyet yok.

### Akıllı Asistan — keşif raporunun güncel depo üzerinde uygulanması

- Önceki P0–P2 commit'leri taban alındı. Dokuz Türkçe iş sorusu yetkili sohbet akışına bağlandı; kaynak linkleri ve veri/tahmin etiketleri gösteriliyor. Kâr köprüsü hacim/karışım, fiyat, maliyet ve iadeyi ayırıyor; dağıtılamayan farkla defter toplamına uzlaşıyor.
- Stok hareketleri günlük SQL özetleriyle okunuyor; 12.000 hareket sınırı kaldırıldı. Haftanın günü, seyrek talep, tarihsel aylık endeks, özel günler, EOQ, dinamik güvenlik stoğu ve paket alternatifleri eklendi. Kritik satın alma planı 24 adayı değerlendiriyor; büyük arama yaklaşık, finansal sınırlar kesin. Öneriler ve paket seçenekleri kendiliğinden sipariş yazmıyor.
- Tedarikçi tutarsızlıklarında belgeli bölüm ayrı ve kısmi gösteriliyor; otomatik nakit limitine kesin borç olarak eklenmiyor. Alacak yaşlandırması hesap ve hareket sayfalarını tüketiyor; aylık nakit projeksiyonu gün oranlı, satın alma limiti tam bütçeyle ihtiyatlı. Gider sapması son yedi tamamlanmış günü kategori bazında tarıyor; sabit bütçeli giderler ayrı.
- Öneri geçmişinde gerçek başlık, karar, ret gerekçesi ve 1/3/7 günlük erteleme var. Sahip mağaza genelindeki asistan sipariş sonuçlarını görebiliyor. Özet, brifing, ticari bakiyeler ve işletme nakdi ortak snapshot'ta; tedarikçi vadesi yeniden sorgulanmıyor. Türkiye tarih dilimleri sabit saat farkına dayanmıyor.
- Sermaye ABC/XYZ'ye ayrı net ciro ve brüt kâr ABC dağılımları eklendi. Kritik stok örnekleminde fiyat ve zamanında teslimatla dengeli tedarikçi adayı gösteriliyor; veri yetersizse birleşik puan üretilmiyor. Nakit panelinde belgeli vadeler, sabit gider bütçesi ve çifte sayılmayan doğrudan nakit geçmişi üç senaryoda birleştirildi.
- Çekirdek veri yükü ölçümü: İzole PostgreSQL 18 ve 502 hareketli sentetik hesapla, önceki HEAD ve güncel çekirdek yükleyici 10'ar sıcak tekrarda iki sırayla ölçüldü. Prisma sorgu olayları 26'dan 20'ye düştü; yerel süre 9–10 ms'den 17–18 ms'ye çıktı. Yeni hesap kontrolleri ve sıralı snapshot nedeniyle bu ölçüm hızlanma göstermiyor; uçtan uca sayfa veya üretim trafiği ölçümü değildir.
- Açık kalan kabul ölçütleri: tüm isteğe bağlı panelleri tek snapshot'a alma ve uçtan uca performans iyileştirmesi; karar motoruna rapordaki bütün risk sinyallerini bağlama ve eylemin sonucu üzerinde nedensel etki doğrulama; tavsiye amaçlı fiyat/teslimat skorunu katalog geneline ve otomatik plana katma. Bu maddeler tamamlandı sayılmadı. Canlı veri, yayın ve SKT/PARTİ/FEFO kapsam dışı.
- Doğrulama: TypeScript, hedefli ESLint, 474 birim testi, izole yerel PostgreSQL 18'de 152 entegrasyon testi (1 filtre nedeniyle atlandı; migration uyumluluğu ayrı geçti), 3 Asistan Playwright senaryosu ve izole Turbopack üretim derlemesi geçti. Playwright dokuz hedef soruyu, imzalı taslağı, bütçe korumasını, mağaza izolasyonunu, kasa rolü engelini ve mobil/tablet/masaüstü taşma kontrolünü kapsadı. Tüm çalışma alanını kapsayan ek tarayıcı testi 240 saniyede zaman aşımına uğradı. Prisma Dev gömülü sağlayıcısı eşzamanlı snapshot testini desteklemedi; aynı test gerçek izole PostgreSQL'de geçti.

### 28 Aralık 2026 — P0 sıfırlama ve yedek hedefi güvenliği

- Taban `284dc0f`: katalog, barkod ve cari hesapları da silen full-wipe hiçbir kalıcı veritabanı için yetkilendirilmez. Yalnızca test harness'in rastgele oluşturduğu yerel veritabanı, kullanıcı, port ve geçici veri dizini kabul edilir; gerçek PostgreSQL kimliği `BEGIN` ve kilitlerden önce ayrı doğrulanır. URL sorgu parametresiyle hedef değiştirme kapatıldı. Salt okunur dry-run değişmedi; eski canlı reset yetki anahtarı kaldırılmış durumdadır.
- `pg_dump` ve izole restore/psql için miras alınan libpq host-adres ve service yönlendirmeleri temizleniyor. Windows'taki büyük/küçük harf farkı ve gerçek dizin yolu bağımsız inceleme sonrası ele alındı. Canlıya full-wipe öneren eski rehber düzeltildi.
- Doğrulama: TypeScript, hedefli ESLint, 553/553 birim testi. Geçici PostgreSQL 18.7 (ayrı rastgele port, DB, parola ve data_directory doğrulaması) üzerinde özel fiziksel hedef testi 1/1 geçti; sahte dizin ve URL reddinde ürün snapshot'ı değişmedi, doğru hedef yanlış token ile confirmation kapısında durdu. Geniş PostgreSQL koşusu 198 geçti, 2 filtre/koşul nedeniyle atlandı (özel hedef testi ayrı geçti; migration uyumluluk testi bu koşuda çalışmadı). 57 mevcut migration yalnızca geçici kümeye uygulandı. Yeni migration, canlı veritabanı erişimi veya gerçek veri silme yok. Bu turda pg_dump/pg_restore araçlarının tamamı kurulu olmadığı için tam şifreli yedek-restore ve gerçekten silen full-wipe provası tekrarlanmadı.
- Açık: katalog ve cari kartları koruyan işlem reseti ayrı güvenli tasarım/uygulama ve izole restore doğrulaması gerektirir. Canlı temizleme için bu full-wipe aracını kullanmayın. Kalan fonksiyonel sayfa/handler matrisi ve mevcut performans hedefleri açık.
- Son kalite kapısı: varsayılan Turbopack üretim derlemesi ve TypeScript başarılı; yayın güvenlik kontrolü 69 Next.js manifestinde ve dağıtım çıktısında özel dosya bulmadı. Derleme açıkça kullanılamayan loopback test bağlantısı ile yapıldı; canlı bağlantı kullanılmadı. Prisma'nın yeniden oluşturduğu eski takipli istemci dosyaları bu dar değişiklik paketine eklenmedi.

### 28 Aralık 2026 — Enterprise Phase 1 / P0 otomatik yayın kontrolleri ve geri yükleme

- Ana `akilli-bakkal-son-surum` dalı ve ilgili PR'ler finansal/çevrimdışı CI'ya eklendi; lint sıfır uyarı, fiziksel hedef denetimi ve üç full-wipe senaryosu, tam şifreli yedek–restore–retention provası zorunlu workflow adımları. Doğrudan push sonrası CI, branch protection/Vercel deploy engeli demek değildir; repository yönetim ayarları ayrıca doğrulanmalıdır. Ayrıntı: [RELEASE_QUALITY_GATE.md](docs/RELEASE_QUALITY_GATE.md).
- P0: geri yükleme, SQL ilk kez çalıştırılmadan önce gerçek ayrı PostgreSQL veri dizini/DB/port/adresini kontrol eder. Test harness `createdb` öncesi ve sonrası fiziksel örneği doğrular. Manifest kimliği arşiv kimliğiyle eşleşmelidir. Unicode UTF-8 parçalı akışta StringDecoder ile korunur; COPY içindeki kullanıcı verisi uyumluluk filtresinden silinmez. Kaynak/geri yüklenen public tablo satır özeti karşılaştırması eklendi; `_prisma_migrations`, sequence'ler, schema ve public dışı veri kapsam dışıdır.
- Gerçek geçici PostgreSQL 17.12 üzerinde: 57 migration uygulandı, geniş 198 entegrasyon geçti/2 koşullu atlama (iki ayrı gate kapandı); migration uyumluluk 1/1, reset/kimlik/finansal mutabakat 4/4. Portatif şifreli yedek/restore 56 public tablo, 55 uygulama tablosunun kaynak-restored özeti eşleşti; Türkçe UTF-8 fikstürü dahil; 30 günlük saklama preview/apply doğru. Windows DPAPI sarmalayıcısı/production yedeği bu prova kapsamı değildir. TypeScript, Prisma validate ve tüm lint sıfır hata/uyarı. Bağımsız risk incelemesindeki bulgular giderildi. Bu turda canlı DB, migration, reset veya ücretli servis kullanılmadı.

### 28 Aralık 2026 — Enterprise Phase 1 / POS indeks stabilitesi ve çoklu kasa

- Kapsamlı offline kuyruk listeleri ve diğer sepetlerde tutulan Decimal rezervasyonları için kararlı referanslar. Kullanıcı/mağaza/cihaz kapsamı ve finansal yazma/kilit mekanizması değişmedi. Aktif sepet değiştirilirken ilgisiz 20.000 ürün indeksinin tekrar hesaplanması önleniyor. Dört yeni birim testi ve bağımsız diff incelemesi.
- 560/560 birim, 198 entegrasyon geçti/2 koşullu atlama (ayrı gate'lerde kapandı), migration, reset ve restore gate'leri önceki Phase 1 birleşik doğrulamasında yeşil; TypeScript, hedefli lint, izole production build/69 manifest trace, offline Chromium 16/16. Offline soğuk başlangıç testinde gerçek online belgeyi beklemeden IndexedDB değerlendirmesi yarışıyordu; senkronizasyon ve izolasyon beklentileri korunarak düzeltildi.
- 20.000 ürünlü üretim browser koşusu 2/2 geçti: 1/2/5/10 kasa son stok yarışında tek satış ve mutabakat, eşzamanlı kart/karma/veresiye ve on kasanın iadesinde tek iade. İlk deneme isteğe bağlı response-end tanısı nedeniyle timeout; bloklamayan diagnostic ile retest başarılı. 10 kasa en geç 12.110 ms hazır olma, 11.563 ms tıklama→istek, 1.010 ms en yüksek TTFB; hız hedefi açık ve farklı makineden önce/sonra hız kıyası yapılmadı. Debian Chromium 156 kullanıldı, Playwright'ın sabit 159 sürümü indirme kısıtı nedeniyle kullanılamadı. [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).
- Sonraki mimari keşif: 67 kaynak dosyada Türkiye biçim/saat/para işaretleri; mevcut Store'da bölge profili yok. [REGIONALIZATION_PLAN.md](docs/REGIONALIZATION_PLAN.md) mevcut Türkiye verilerini koruyan, sürümlü bölge profili ve tenant/şube ayrımı için tasarım sırasını belgeliyor; uygulama/migration değil.

### 28 Aralık 2026 — POS katalog stabilitesi ve teşhis (test edilmiş yerel sprintin tamamlanması)

- Online/offline katalog kaynakları ayrı memo bağımlılıkları; etkili kuyruk rezervasyonları için canonical Decimal key ve snapshot-local lazy Türkçe arama. Bounded checkout faz mark'ları yalnız zamanlama içerir. Bağımsız inceleme finansal yazma, lease, kapsam ve stok davranışının değişmediğini doğruladı. 567/567 birim, 198 entegrasyon geçti/2 koşullu atlama, 16/16 offline browser, 2/2 büyük veri browser, TypeScript, sıfır uyarılı lint ve izole Turbopack/69 manifest kontrolü geçti. Önceki ayrı migration ve reset gate'leri saklıdır.
- Arama CPU karşılaştırması aynı 20.000 sentetik üründe 25 vaka, 5 tur: 2666.28 ms önce / 132.05 ms sıcak / 307.97 ms yeni snapshot; ürün listeleri birebir eşit. Tek dalga 10 kasa en geç 12.828 saniye; stage fazı 11.916 saniye. Checkout hız hedefi açık, yalnız arama hesaplaması kazancı doğrulandı. [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md).
- Türkiye kapsamı devam eder: İrlanda, SKT/PARTİ/FEFO ertelendi; offline kapsamı yalnız acil POS satışları. Canlı DB veya schema değişikliği yok.

### 28 Aralık 2026 — P0 cari ödeme kurtarma ve erişim envanteri

- Müşteri ve tedarikçi detay ekranının online ödeme komutu gönderilmeden önce aynı sekmede mağaza/kullanıcı/işlem/cari hesap kapsamıyla saklanır. Kesinti ve yenilemede aynı UUID ve tutar, yöntem, not, varsa belge kimliği tekrar kullanılır; eşleşen sunucu makbuzu dışında belirsiz önceki işlem temizlenmez. Eski POS çağrısının redirect sözleşmesi korunur. Müşteri satır kilidinden sonra mükerrer istek yeniden kontrol edilir. Yeni sekme/cihaz, sekmenin kapatılması/depolama temizlenmesi ve farklı ödeme giriş noktaları arasında tek komut garantisi bu sprintte yoktur; POS zaten farklı IndexedDB kurtarma akışı kullanıyor. Gider ve manuel kasa hareketi kurtarma açık. `?payment=1` eski başarı bildirimi kurtarma kanıtı değildir; bildirimin makbuzla birleştirilmesi açık.
- Özel ürün veresiye müşterisinin desteklenmeyen karma/offline satışı artık `PRODUCT_CREDIT_UNSUPPORTED_SALE` olarak kesin hata döndürür; eski offline HTTP akışı 409, sealed akış mevcut REVIEW sınıflandırmasına düşer. Karma ve eski HTTP 409 denemelerinde stok/kasa/yevmiye/cari kayıtların değişmediği gerçek PostgreSQL'de test edildi; sealed sınıflandırması statik inceleme, yeni özel sealed test veya offline katalog ön-engeli henüz yok.
- Erişim envanteri 76 Server Action, 19 yöntem/18 HTTP rota, 41 sunucu sayfasıyla eşlendi. 71 kimlik doğrulamalı workspace işlemi için 368 olumsuz rol/oturum testi ve değişmeyen mağaza durumu doğrulandı. CI envanter eşitliği kontrolü eklendi; bu sayı tam dinamik kaynak/tenant matrisi anlamına gelmez.
- 572/572 birim, 199 PostgreSQL entegrasyonu geçti/2 koşullu atlama; ayrı önceki reset ve migration gate'leri saklı. Chromium 156 alternatif headless ile gerçek sunucu yanıtı kaybı testi 1/1 geçti (müşteri ve tedarikçi tam ödeme, yenileme, aynı anahtar, tek cari/kasa/yevmiye/audit kaydı, yevmiye farkı 0). İzole Turbopack build ve TypeScript geçti. Bağımsız statik incelemede engelleyici bulgu yok. Test fixture açılış bakiyeleri direkt kurulduğundan bu E2E tüm açılış muhasebesi mutabakatı değildir. Canlı DB veya schema değişikliği yapılmadı; İrlanda kapsam dışı.

### 29 Aralık 2026 — P0 kasa/gider ve kesin ödeme bildirimi

- Gider ve manuel nakit hareketi formu, gönderim öncesinde aynı sekmede kapsam, özgün kasa oturumu, UUID ve tam form alanlarını saklıyor. Aynı işlem anahtarı transaction advisory lock ile seri hale getiriliyor; eşleşen POSTED journal önce kontrol ediliyor, yeni nakit yazımı özgün açık kasa satırına kilitleniyor. Eski çağrıların redirect sözleşmesi korundu. Kesin kapalı/eksik eski kasa reddi, aynı anahtarla kayıt olmadığını doğruladıktan sonra bekleyen işlemi kaldırabiliyor.
- Müşteri, tedarikçi ve kasa ödeme başarı bildirimi artık eşleşen sunucu makbuzundan geliyor; eski URL parametreleri başarı kanıtı değil. Kasa ve cari formlarda aynı sekme kurtarması sağlandı. Farklı sekme/cihaz ve POS-cari ortak kurtarma ayrıca açık.
- 572/572 birim, 200 PostgreSQL entegrasyonu geçti/2 koşullu atlama, 2/2 Chromium 156 headless hedefli E2E (gider, manuel hareket, tam müşteri/tedarikçi ödemesi; kayıp yanıt, kapanmış kasa ve hiç gönderilmemiş komut), TypeScript, sıfır uyarılı lint, envanter eşitliği ve izole Turbopack üretim derlemesi geçti. İlk ek kasa testinde fikstür ikinci açık kasa yaratmaya çalıştı; doğru aktif oturum kapatılır şekilde düzeltildi ve tekrar test geçti. Bağlantının kasıtlı kesildiği browser testinde Next stream hata mesajı gözlendi, nihai işlem kontrolleri geçti. Bağımsız statik inceleme engelleyici bulgu bildirmedi.
- Önceki 893d59a ana dal CI #94 tüm işler başarılı. Canlı veri/şema, İrlanda ve SKT/PARTİ/FEFO değişmedi.

### 29 Aralık 2026 — Türkiye SaaS bütünleşik pilot

- Ayrı platform MFA/oturum, fiyat sürümü, manuel doğrulanmış banka ödemesi ve ters kayıt, append-only audit, abonelik erişimi/kotalar, OWNER abonelik merkezi, kamuya açık tanıtım ve test otomasyonu eklendi. Mevcut müşteri/kasa/finans kayıtları platform tahsilatlarından bağımsız. [SaaS pilot teslimi ve açık yayın kapıları](docs/SAAS_DELIVERY_2026-12-29.md).
- 602 birim, 14 SaaS entegrasyon, commerce 111 geçti/2 koşullu atlandı, 6 hedefli kampanya regresyonu ve 1 eski kayıt migration uyumluluk testi geçti. 59 migration ve şema farkı sıfır. Kod pilot dalında; native PostgreSQL/Chromium, offline ticari yetki ve gerçek ödeme/işletim onayı açık. Canlı DB/yayın yok.

- Aynı gün: ilk uzak pilot `5f97298` CI #52522035205 gerçek PostgreSQL 214 geçti/2 koşullu atlandı, eski migration 1/1, reset guard 4/4, encrypted backup/restore/retention ve mevcut offline Chromium başarılı. Super Admin E2E yanlış OTP reddini gördü fakat Next route announcer ile çift alert selector engeli çıktı; seçici ayrıştırıldı, SaaS browser işleri bağımsızlaştırıldı.
- Ücretli/deneme/ek süre sınırı yerel kataloğa yansır; yeni offline satış, süre dolumu/geri saat veya sunucudan ticari 403 sonrasında engellenir. Kuyruk ve mükerrer makbuz korunur, yeniden doğrulama ile pencere yenilenir. Bu istemci koruması güvenilir imzalı geçmiş yetkiyi ikame etmez; sunucu sync anında yetkiyi kontrol eder. 604/604 birim, tekrar üretim derlemesi ve lint geçti; yeni native browser gate açık.

- SaaS pilot CI #52522893960 (6fcd0dc) Super Admin 1/1, müşteri/ticari sayfa 2/2 ve offline POS 16/16 Chromium kabulü geçti. Ücretli Akıllı Asistan ve gelişmiş analiz için sunucu tarafı modül kontrolü eklendi; standart tarihi rapor korunur. Yeni customer CI enforcement yalnız geçici DB'de etkinleşir ve doğrudan premium URL reddini sınar; son yerel 604/604 birim, üretim build/lint başarılı.

### 29 Aralık 2026 — Kullanıcı kararı: ücretsiz ilk sürüm

- Furkan, insanların yararlanması için şimdilik ücretsiz kullanımı seçti. Ücretli mod açıkça ayrı `SAAS_BILLING_ENABLED` bayrağı altında kapalı; enforcement tek başına mağazaları kilitlemez. Yeni ücretli yayın/deneme/aktivasyon ve tahsilat reddedilir, geçmiş ödeme düzeltmesi mümkün kalır.
- Kamuya açık site gerçek 0 TL ücretsiz erişim ve kayıt CTA, OWNER merkezi ücretsiz tam erişim ve korunmuş eski makbuzlar, Super Admin ücretsiz kullanıcılar ve geleceğe özel taslak paketler. [Ücretsiz-first rehber](docs/SAAS_FREE_FIRST.md).
- 605/605 birim, 16/16 SaaS izole entegrasyon, 59 migration/diff sıfır ve 74 manifest build başarılı. Paid/free browser matrix ile iki modun bağımsız CI kabulü hazır. Önceki kapsamlı CI'da kasa gideri testinin eski URL bekleyişi tespit edildi; gerçek kurtarma makbuzu metni ve aynı DB mutabakatı ile test güncellendi. Canlıya müdahale yok.

### 31 Aralık 2026 — Finansal denetim merkezi (yayın adayı)

- Muhasebe ekranından isteğe bağlı, OWNER/MANAGER kapsamlı salt okunur denetim. RepeatableRead ve READ ONLY; normal sayfa yüküne sorgu eklenmez, istemci prefetch kapalı. Cari kart bakiyesi imzalı hareket toplamıyla kart bazında karşılaştırılır (birbirini götüren farklar dahil). Kapalı kasaların fiziksel nakit formülü ve kesinleşmiş fiş satır/dengesi aynı veri anında kontrol edilir. Mevcut mağazanın yabancı müşteri/tedarikçi/kasa referansları yalnız sayıyla raporlanır, yabancı bilgiler gösterilmez.
- Her kategorinin tam aday sayısı ve ilk 25 ayrıntı gösterilir; cari arşivler dahil. Geçmiş veri eksikliği aday üretebilir, otomatik muhasebe/stok düzeltmesi yapılmaz. Başka mağazanın kendi kayıtlarından gelen ters yönlü hatalı referanslar, tüm olayların source mutabakatı ve büyük mağaza süre ölçümü açık. Tarama zaman aşımı veya hata durumunda temiz sonuç göstermez. POS ve geçmiş mükerrer fatura incelemesine bağlantı eklendi.
- Yeni gerçek-PG entegrasyon ve tarayıcı kabul senaryoları: eşleşen ve zıt farklar, geçerli kapanış farkı, nakit/kart ayrımı, mağaza kapsamı, OWNER/MANAGER/CASHIER erişimi, read-only ve ayrıntı sınırı, mobil ve yeniden tarama. Bağımsız statik risk incelemesi engel bildirmedi. Yerel kısmi kaynak kopyası üzerinde tip/lint; gerçek ana dal adayı için tüm native CI ve Vercel kontrolü zorunlu. Üretim DB, şema, migration, ücretli servis, İrlanda ve SKT/PARTİ/FEFO değişmedi.

### 31 Aralık 2026 — P0 cari ödeme özgün kasa oturumu (yayın adayı)

- V2 müşteri nakit/kart tahsilatı ve tedarikçi nakit ödeme komutu ilk gösterilen açık kasa oturumuna ve aynı işlem fingerprint'ine bağlıdır. Özgün kasa kapanmış veya geçersizse transaction tamamen geri alınır; yeni kasaya yazılmaz. Aynı anahtarla önceden kesinleşmiş kayıt, kasa değişmiş olsa bile önce doğrulanır. Tedarikçi banka/kart ödemeleri ve eski POS/doğrudan çağrı sözleşmesi korunur.
- Eski v1 bekleyen işlem, eşleşen mevcut makbuzu doğrulayabilir; önceden kesinleşmemiş kasa bağımlı komutun özgün kasası bilinmediğinden yeniden yazılmaz ve inceleme için tutulur. V2 terminal kasa reddi kesin yazılmama sonucuyla bekleyen komutu serbest bırakır; belirsiz yanıtlar tutulur. Eski tarayıcı oturumu güncellenmiş uygulamayı yeniden yüklemelidir. Sekme/cihazlar arası ortak komut sahipliği henüz yoktur.
- Gerçek, fiziksel kimliği doğrulanmış izole PostgreSQL 18.3: 60 migration, yeni entegrasyon 5/5; 7 birim testi, hedefli lint ve kısmi tip kontrolü başarılı. Kasa değişimi, eski makbuz, yabancı/geçersiz kasa, aynı anahtarlı yarış, gerçek eşzamanlı kasa kapatma/tahsilat serileştirmesi, sıfır ek cari/kasa/yevmiye/audit ve tedarikçi banka/kart kapsamı doğrulandı. Bağımsız statik inceleme engel bildirmedi. Kasa değişiminden sonra kayıp yanıt kurtarma tarayıcı testi güncellendi; tam native CI ve Vercel yayını ayrı beklenen kapılar. Canlı DB veya şema değişikliği yok.

### 31 Aralık 2026 — Denetim merkezi işlem–yevmiye kapsamı (yayın adayı)

- Aynı salt okunur snapshot'ta etkin muhasebe sonrası pozitif satış, iade, alış ve gider olaylarının aynı mağazada tam bir POSTED yevmiye fişiyle bağlantısı incelenir. Eksik veya birden fazla fiş adayları, işlem kimliği/tarih/tutar ve bağlı fiş sayısıyla listelenir. DRAFT/VOID ve yabancı mağaza fişleri eşleşme değildir; tam aday sayısı ve ilk 25 ayrıntı.
- Bu sınırlı kapsama taraması tahmini veya ispatlanmış tutar mutabakatı değildir: etkinleşme öncesi/eşzamanlı ve sıfır tutarlı olaylar, eksik vergi üst bilgili alışlar, özgün canonical POSTED satış fişi olmayan iadeler kapsam dışıdır. Etkin muhasebe yoksa sonuç hesaplanmadı olarak görünür; kapanmış eski muhasebe dönemleri sonradan hariç tutulmaz. Veri yazma, migration, otomatik düzeltme ve harici bağlantı yok.
- Kaynak doğrulayıcı 3/3 gerçek izole PostgreSQL, 60 migration; birleşik denetim ve kaynak entegrasyon testleri gerçek PostgreSQL’de 6/6. Tam native CI ve Vercel kapıları açık.

### 31 Aralık 2026 — Aynı tarayıcıda ortak bekleyen cari ödeme (taslak)

- Aynı origin/tarayıcı profili, mağaza, kullanıcı, işlem türü ve hedef kart için Dexie IndexedDB transaction tek bekleyen komutu sahiplenir. Sekmeler aynı UUID ve özgün kasa bilgisiyle tekrar doğrular; eski deneme reddi ve geç kalmış temizlik yeni komutu silemez. BroadcastChannel yalnız bildirimdir, yetkili karar transaction içinde verilir.
- Eski sessionStorage komutları korunarak taşınır; farklı belirsiz komutlar kalıcı çakışma olarak yeni işlemi engeller. Kesinleşmiş kimliğin tekrar canlanmasını önleyen tombstone yalnız opak kapsam/UUID ve SHA256 tutar, tutar/açıklama/belgeyi tutmaz. Site verisi silinmesi, eski deployment açık kalan sekmeler, farklı cihaz/tarayıcı ve POS ortak protokolü kapsam dışıdır. Çakışmalarda otomatik silme yoktur; çözüm iş akışı sonraki aşamadır.
- Yerel overlay tip, hedefli lint ve 10/10 birim başarılı. Gerçek iki sekmeli IndexedDB yarış ve uygulama uçtan uca testi eklendi; yerel Chromium executable eksik olduğundan kesin native CI browser sonucu bekleniyor. Bu taslak canlıya alınmamalıdır, başarılı doğrulama ve bağımsız güvenlik incelemesi gerekir. Canlı DB/şema/migration/ücretli SaaS/İrlanda değişmedi.
- Yayın kaydı: #23 ana dal 30edddd (640 birim, 233 PG, 54 browser; 3 PG ve 1 browser atlandı; Vercel başarılı); #24 ana dal e9bdc0d (642 birim, 238 PG, 54 browser; 3 PG ve 1 browser atlandı; PR Vercel başarılı). #25 exact CI bekleniyor.

### 1 Ocak 2027 — Finansal güvenlik ve tutarlılık: üç yayın adayı

- Önceki #26 (35c85e1) tüm native CI ve Vercel dağıtımı başarılı. 645 birim, 242 PostgreSQL, 56 tarayıcı geçti (3 PG/1 browser atlandı); sonraki ana dal CI da başarılı.
- Çakışan cari ödemeler: ayrı salt okunur doğrulama Server Action, kimlik/rol/mağaza/cari/UUID/tür/imzalı tutar/özgün fingerprint ve tam komut SHA256 eşleşmesi. Ödeme eylemi çağrılmaz, kayıt yazılmaz. Atomik tarayıcı CAS yalnız ispatlanmış komutun tombstone'unu ekler ve kendi gölgesini temizler; eşleşmeyen/bulunamayan kayıtlar korunur; tek kalan eski çatışma da bloklu. Eski fingerprint baytları korunur. Ayrı tarayıcı/cihaz/POS, iptal veya bulunamayan işlemin güvenli çözümü açık. 5 yeni fingerprint birim, 11 ortak recovery birim, 9/9 gerçek PG (4 yeni + 5 eski), tip/lint başarılı; iki sekmeli gerçek browser kabulü tam CI bekliyor. Server Action erişim envanteri güncellendi.
- Muhasebe tutar taraması: etkinleşme sonrası pozitif satış, iade, vergisi tam alış ve kanalı bilinen giderlerde tek canonical, yapısal geçerli POSTED fişin brüt borç/alacak tarafı kaynak tutarıyla karşılaştırılır; satış/iade COGS hariç. Tam aday sayısı, en fazla 25 bulgu, incelenen/kapsam dışı sayıları. KDV, maliyet, ödeme dağılımı veya tüm stok mutabakatı iddiası yok. 9/9 gerçek PG (3 yeni + 6 önceki), tip/lint geçti; browser CI bekliyor.
- Ürün kataloğunda yalnız OWNER/MANAGER isteğe bağlı stok tutarlılık denetimi. Read-only RepeatableRead, normal katalog yüküne tarama eklemez. Sıfırdan başladığı açık, ilk zaman sırası tekil ve tüm satırları aritmetik tutarlı geçmiş için hareket toplamı–stok kartı karşılaştırılır; eksik geçmiş/belirsiz açılış/eksik envanter kapsam dışı açıkça gösterilir. Tam değerli hareket satırlarının kendi aritmetiği ve bu mağazanın dışa taşan kapsam referansları ayrı; yabancı detay yok. İlk real PG 3/3; son sorgu projeksiyon ve boş kapsam başlığı geliştirildi. Kapsam fiziksel sayım kanıtı ve değerleme değil. Exact CI zorunlu.
- Öncelik: cihazlar arası sunucu tarafı durable command claim ve belirsiz kayıt/cancel durumu (şema/yedek/migration/rollback ayrı gate), stok–işlem–yevmiye maliyet/KDV mutabakatı; 10 kasa yük ölçümü; Türkiye mali entegrasyonları; canlı yedek kurtarma. Üretim veritabanı, migration, İrlanda, SKT/PARTİ/FEFO ve ücretsiz SaaS kararı değişmedi.

### 1 Ocak 2027 — Akıllı Asistan Intelligence Master: doğrulanabilir karar desteği (yayın adayı)

- INT-P0-01: tek karar sıralaması, 7 günlük belgeli ödeme ve projeksiyon gider/rezerv farkı; tahsilat veya yeni satış varsaymaz. Eksik finans kapsamı ayrı sinyal, negatif kayıtlı bakiye de risk, vade tek başına stok/kasa riskini örtmez. READ/SNOOZED/DISMISSED kritik sinyalleri silmez; görev tercihleri değiştirilmez. Günlük ekran ve üç iş sohbeti aynı saf karar motorunu kullanır; sohbet kayıtlı mağaza rezervi ve 30 günlük görev dönemi, ekran seçili dönem/senaryo. Karar açıklaması ve kaynağı görünür; karar satın alma veya ödeme yetkisi değildir.
- INT-P0-02: stoklu tamamlanmış günlük gözlemler, aynı tarihsel seçim pencerelerinde adaylar, son 7 ayrı sabit-köken doğrulama ve baz model; WAPE, sapma ve kapsama bağlı sezgisel HIGH/MEDIUM/LOW; LOW doğrulanmış modelden miktar ve EOQ önerisi yok, mevcut açık etiketli kayıtsız-hareket-geçmişi fallback ayrı. 7/14/30 talep aralıkları tam tarihsel pencere veya kısa ölçeklenen hata; örtüşebilir ve seçim dönemini içerebilir, olasılık garantisi yok. Sonradan bağlı iadeler geçmiş seriyi revize edebilir. 1 kısa holdout geleceği kanıtlamaz.
- INT-P0-03: işletme nakit akışı 7/15/30 gün, İstanbul yarından başlar, seçme/held-out zaman pencereleri ayrıldı ve delay taşması engellendi. Kayıtlı hareket/zero-fill kapsamı, işaretli hata, ortalama ve en büyük mutlak doğrulama hatası, örtüşmeyen pencere sayısı. Veri eksikliği, bugünün kalan kısmı ve eksik muhasebe kapsamı açık; tek örtüşmeyen 30g pencere istatistiksel güven kanıtı değil.
- INT-P1-01: minimum üstü aktif ürünlerde son 30 tamamlanmış gün brüt satış/stok oranı ile 40 aday; tenant-scope read-only RepeatableRead, doğrulanmış model ve HIGH/MEDIUM, zamanlı kalan teslimatlar, belirsiz teslimat/kalite dışlamaları, 1–30 gün explicit bekleme süresi. Sabit talep hızı ve teslim gününün başı varsayımı. Arayüz, tarama kapsamı, günlük karar sıralaması ve Türkçe sohbet; en fazla 8 sohbet sonucu, 40 tarama. Otomatik sipariş/kayıt veya bütçe geçişi yok. Örneklem tüm kataloğu kapsamaz.
- Yerel birleşik ilk tur 650/650 birim (74 dosya); ek karar testi sonrası 651/651. Fiziksel, ayrı loopback PostgreSQL'de 35/35 inventory insights ve proaktif entegrasyon (20k ürün fixture dahil, tüm 60 migration yalnız geçici DB). Üç ayrı uzmanlık ve çapraz inceleme tamamlandı; Prisma/TS derleme yerel build başarılı. Yerel Chromium başlatılamadı (sistem binary eksik), native GitHub CI ve Vercel exact-head şart. Eski #27 CI 53106287862: 651 birim/252 PG/57 browser geçti; 3 PG/1 browser atlandı; tek eski ürün navigasyonu testi yeni denetim linki beklentisi eksik, 5dc9d9e düzeltildi ve yeni CI 53107906048. Hiçbiri native tam kapı geçmeden ana dala birleştirilmez.
- Kalan: makine/cihaz/POS ortak kesin işlem protokolü, gerçek işletme verisi ile tahmin-vintage/kalibrasyon ve sezon/promo ölçümü, daha geniş katalog için performans kontrollü risk tarama, tam ürün-maliyet/KDV/muhasebe mutabakatı, 10 kasa ve canlı yedek kurtarma. Türkiye kapsamı, İrlanda, SKT/PARTİ/FEFO, ücretsiz SaaS ve canlı DB/şema/migration değişmedi.

### 1 Ocak 2027 — Alan adı beklemeden kontrollü işletme daveti

- Otomatik doğrulama hazır değilken yalnız ayrı MFA'lı Super Admin üzerinden yeni pasif/doğrulanmamış OWNER ve bağımsız Store oluşturulur. Ham 24 saatlik tek kullanımlık bağlantı yalnız oluşturma/yenileme yanıtında görünür; doğru posta kutusuna manuel teslim şart. İptal/yenileme ve aktivasyon User satırı kilidinde, admin işlemleri ayrıca canlı admin/oturum, origin ve tekrar anahtarı ile korunur.
- Normal kayıt, doğrulama ve reset tokenlarından ayrı hash namespace. Mevcut adresli kullanıcı dönüştürülemez; parola kullanıcı tarafından belirlenir. Aktivasyon authVersion artırır ve tüm doğrulama/reset tokenlarını tüketir. Pasif owner reset'i reddedilir. Birlikte finans/abonelik/ücret/otomatik ödeme yok. Üretim şema/migration veya veri yazımı gerekmiyor. Otomatik mail olmadan unutulan parola ve önceki yarım kayıt kurtarma bu işin kapsamı değil.
- Admin davet listesi, mobil form, tanıtım/kayıt/yardım sayfalarında davet açıklaması; ayrı /davet formu. [MANUAL_OWNER_INVITATIONS.md](docs/MANUAL_OWNER_INVITATIONS.md). Bağımsız statik güvenlik incelemesi tamamlandı; gerçek alıcıya gönderim yapılmadı.
- Ek doğrulama: 18/18 hedefli gerçek PostgreSQL, 703/703 birim, TypeScript ve 89 manifestli izole Turbopack build geçti. İlk native tarayıcı denemesinde davet oluşturma/etkinleştirme/giriş başarılı; mobil sidebar'daki gizli ilk öğeyi seçen test locator'ı dashboard main'e daraltıldı. Dev Server Function argüman logları kapatıldı; gerçek parolalar/tokenlar geliştirme konsolunda varsayılan olarak yazılmamalı.

### 1 Ocak 2027 — Misafir demo (yayın adayı)

- `/demo` ziyaretçi hesabı, gerçek veri, ödeme veya sunucu yazımı olmadan yerel bellek içinde küçük bir sentetik POS kataloğu gösterir. Arama, sepet, stok sınırı, nakit/kart simülasyonu, son 5 satış, stok kuralı ve sıfırlama. Tam Akıllı Asistan analizi değil; örnek basit kurallar. Kuruş bazında tam sayı; yenilemede bellek sıfırlanır. Offline senkronizasyon bu rotada çalışmaz.
- Tanıtım hero ve kayıt engeli ekranından erişim. İki birim testi ve public E2E (mobil, satış, stok, ödeme, arama, reset, hiçbir ağ yazımı) eklendi. Canlı mağaza verisine erişim, migration, alan adı alımı, otomatik ödeme yok.

### 1 Ocak 2027 — Önceden yarım kalmış kayıtlar için manuel doğrulama (yayın adayı)

- Super Admin ayrı origin/MFA/oturum/tekrar-anahtarı kontrolü ve User satır kilidiyle yalnız aktif, doğrulanmamış, normal OWNER için canonical /verify-email bağlantısı üretir. Ham token bir defa gösterilir; yalnız tam e-posta kutusuna özel gönderilmelidir. Asıl kayıt parolası mevcut public verifyEmail tarafından şart koşulur. Hesabın hiçbir alanı, parola veya mağazası değişmez; yeni mağaza/abonelik yok.
- Davetle ayrılmış pasif hesaplar, doğrulanmış hesaplar ve personel kapsam dışıdır. Eski geçerli tokenlar korunur, manüel üretim hesapta 5 canlı token varken durur; otomatik yeniden gönderim ayrı hız sınırına tabidir. Platform audit. Otomatik e-posta ve unutulan parola kurtarma hâlâ doğrulanmış gönderici gerektirir.

### 1 Ocak 2027 — Kamuya açık davet iletişimi (yayın adayı)

- Otomatik mail hazır değilken kayıt/davet, doğrulama isteği, parola sıfırlama ve yardım sayfaları gerçek durumu açıklar. Sadece açıkça yapılandırılmış ve doğrulanan biçimdeki `SAAS_SUPPORT_EMAIL` adresine ayrı mailto talepleri; otomatik ağ gönderimi veya gerçek alıcı yok. Destek adresi yoksa ziyaretçiye bu durum açıklanır. Parola sıfırlama formu kullanılamazken gizlenir. Yeni şema veya ücret yok.
- TypeScript, hedefli lint, izole Turbopack üretim derlemesi ve 90 manifest trace kontrolü geçti. Geçici loopback üretim sunucusunda 5 public rota × 2 iletişim yapılandırması (adres yok/sentetik adres) 10/10 HTTP/HTML doğrulaması; gerçek mail ve canlı DB kullanılmadı. E-posta kapalı platform tarayıcı kontrolü eklendi; uzak exact-head CI zorunlu.

### 1 Ocak 2027 — Davet bağlantısı eksik sayfa güvenliği (yayın adayı)

- Davet sayfası fragment okunmadan veya 64 hex karakterlik bağlantı yokken parola ve e-posta formu göstermez. Bağlantıyı kaynağından yeniden açma ve kayıt/davet seçenekleri yönlendirmesi sunulur. Geçerli biçim sunucu yetki/son kullanma kontrolünün ikamesi değildir; mevcut sunucu işleyişi değişmez. Doğrudan, hatalı fragment ve hatalı query rotaları için gerçek browser regresyonu eklendi.
- Yerel TypeScript, hedefli ESLint, Turbopack üretim derlemesi/90 manifest trace ve iki SSR HTTP kontrolü başarılı; gerçek browser fragment ve aktivasyon kontrolleri exact-head CI bekliyor. Canlı DB yazımı yok.
