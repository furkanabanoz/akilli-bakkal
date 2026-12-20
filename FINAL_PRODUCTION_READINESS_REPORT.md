# Akıllı Bakkal — Ultimate Master Completion

## Cari pozisyon mimarisi

Belgeye dayalı avans, fazla ödeme/tahsilat, iade ve negatif devir pozisyonları için [mimari, fişler ve geçiş prosedürü](ACCOUNTING_ARCHITECTURE_REPORT.md). Tarihsel bakiyeler otomatik sınıflandırılmadı. Üretim onayı verilmedi.

## Son dört engel — üretim onayı yok

[PASS/FAIL/BLOCKED tablosu ve ölçümler](FINAL_FOUR_BLOCKERS_REPORT.md). Kısmi iade tekrarına karşı sürüm koruması eklendi. Sipariş avansları, tam sunucu matrisi ve birleşik offline yük kabulü kapanmadı.

## Production Blocker Resolution — üretim onayı yok

Mağaza bazlı dönem kapanışı ve hareketli pozitif cari devir düzeltmesi izole PostgreSQL'de doğrulandı. Negatif devir/avans ve bütün sunucu işlemlerinin kombinasyon matrisi açık. [Kanıtlar, ölçümler ve kalan işler](PRODUCTION_BLOCKER_REPORT.md).

## Final Release v1.0 — üretim onayı yok

[Ekran bazında durum ve BLOCKER–LOW sınıflandırması](FINAL_RELEASE_REPORT.md). Mevcut, ticari hareketi olmayan devrin aktivasyon sonrası fark fişiyle düzeltilmesi destekleniyor. Negatif devir/avans, genel dönem kilidi ve normal hareket görmüş cari devrinin düzeltmesi hâlâ açık. İstatistikler yerel action yüküne aittir; on bağımsız kasa kabulü veya fiziksel/bulut onayı verilmedi.

## v1.0 UI/UX ve cari devir teslimi — 20 Aralık 2026

**İzole sürüm adayı doğrulandı; üretim onayı verilmedi.** Önceki turun sıfır dışı cari giriş engeli, pozitif müşteri alacağı ve tedarikçi borcu için kapanmıştır: hazırlıkta OWNER manuel veya CSV girişini önizler; düzeltme fark fişiyle yapılır. Negatif devir/avans ve aktivasyon sonrası düzeltme kapsam dışıdır. Tarihsel ticari kayıtlar test verisidir ve onarılmadı.

Kod: `e345307` ve `3d48e9f`. 39 birim, 64 PostgreSQL entegrasyon, 1 migration, 6 işlevsel/görsel E2E, 1 büyük veri E2E ve 16 offline testi geçti; 1 emekli tarayıcı senaryosu atlandı. TypeScript, ESLint, Prisma validation ve production build geçti. 430 görsel taşma kontrolü ve 172 axe taramasında raporlanan ihlal yok. 48 public tablo izole şifreli restore edildi; 30 günlük rotasyon geçti. [Teslim raporu, görüntüler ve açık kabul maddeleri](MASTER_UIUX_DELIVERY_REPORT.md).

## v1.0 üretim aktivasyonu

**Üretime geçiş yapılmadı; kabul maddeleri açık.** Bakım, verinin temizlenmesi, aktivasyon, fiziksel cihaz ve pilot için [11 adımlı plan ve geri dönüş kararları](PRODUCTION_ACTIVATION_GUIDE.md) hazır.

- **Aktivasyon:** Boş mağaza hiçbir özel hesap ön kurulumu olmadan aktifleşti. 20 varsayılan hesabın türü/aktifliği aktivasyon transaction'ında doğrulanıyor. İki eşzamanlı denemeden biri başarılı oldu ve bir aktivasyon olayı yazıldı. Eksik/uyumsuz bakiye, unvalued stok, hatalı maliyet ve pasif 600 hesabı reddedildi. İzole LEGACY mağaza, doğrulanmış şifreli yedekten sonra resetlenip açılışların ardından aktif edildi; ilk 12,50 TL satışın hasılat, KDV, nakit ve stok maliyet fişi doğrulandı.
- **Cari açılış sınırı:** Testte mevcut 15 TL alacak ve 25 TL borç fikstürü mutabık kılındı. Bu sürüm sıfır dışı açılış cari bakiyesi girişi/içe aktarımı sunmuyor. Gerçek devir bakiyesi gerekiyorsa bu bir üretim geçiş engelidir. Eski test belgeleri onarılmadı.
- **Güvenlik:** Üç rol için 36 yol ve seçili API/CSV matrisi, mağaza dışı kayıt reddi ve eski mağaza oturumunun geçersizleşmesi geçti. 65 Server Action kaynak envanteri incelendi; tüm rol/girdi kombinasyonları dinamik olarak tamamlanmadı. [Sınırlar ve sonuçlar](SECURITY_AUDIT_REPORT.md).
- **Hız:** 20.000 ürünlü yerel production derlemesinde fiziksel DOM'a aynı anda en fazla 60 kart yerleştiriliyor. Üç örnekte POS hazır olma medyanı 628 ms; barkod 297 ms, satış onayı 862 ms. Gösterge paneli, raporlar, muhasebe ve ürün araması dahil gerçek tarayıcı/TTFB ölçümleri [performans raporunda](PERFORMANCE_REPORT.md). İlk tam katalog DOM denemesi satış isteğine ulaşmamıştı; düzeltmeden sonra üç satış geçti.
- **Yedek:** 48 public tablo izole restore edildi; 47 iş tablosu migration kontrolünde korundu. 30 günlük önizleme ve uygulama testinde son iki doğrulanmış arşiv korundu. [Windows kurulum ve kurtarma](BACKUP_AND_RECOVERY_GUIDE.md) hazır; üretim hesabı, gerçek alarm teslimi ve zamanlayıcı açık.
- **Final testler:** 37 birim, 1 migration uyumluluk, 64 PostgreSQL entegrasyon, 5 işlevsel E2E, 1 büyük veri tarayıcı E2E ve 16 offline Chromium testi geçti. 1 emekli PIN/WebAuthn tarayıcı testi bilinçli olarak atlandı. TypeScript, ESLint, Prisma doğrulaması ve izole Turbopack build (32/32) geçti. Fiziksel cihaz, üretim yükü ve tam erişim matrisi kabulü verilmedi.
- **Kod commit'leri:** `2b18e98` açılış/aktivasyon, `e9b4dd3` erişim, `13abc2a` POS ve doğrulama çalıştırıcıları. Canlı veri silme, muhasebe aktivasyonu, migration, GitHub push veya deploy yok.

**20 Aralık kapsam güncellemesi:** Kullanıcı, mevcut ürün, stok, cari ve finansal hareketlerin tamamının test verisi olduğunu doğruladı. Aşağıdaki 21 tarihsel belge ve eski bakiye farkları canlı işletme verisi değildir; tek tek onarım üretim önkoşulu değildir. Önkoşul, onaylı temizlik ve boş mağaza kabulüdür. [Reset rehberi](PRODUCTION_DATA_RESET_GUIDE.md).

### Boş mağaza ve reset doğrulaması

- İzole PostgreSQL 18'de sıfır stokla başlandı. Uygulama giriş noktalarından KDV'li alış, nakit ve veresiye satış, kısmi iade, müşteri tahsilatı, tedarikçi ödemesi ve gider kaydı işlendi. Kapanış **94,50 TL**, stok değeri **48,00 TL**, müşteri **7,50 TL**, tedarikçi **52,00 TL** oldu; cari ve stok kontrol hesaplarıyla fark **0,00 TL**. İndirilecek KDV **12,00 TL**, hesaplanan net satış KDV'si **4,17 TL**, satılan mal maliyeti **12,00 TL** doğrulandı. Mizan ve defter çıktıları mevcut endpoint'lerden kontrol edildi. Eski farklar bu güncel akışta yeniden üretilmedi; tarihsel oluşum nedenleri belirlenmiş sayılmaz.
- Salt okunur kontrolde yapılandırılmış mağaza `LEGACY` durumunda. Mevcut alış akışı bu modda vergi ayrımı olmayan tarihsel tip alışlar için alış fişi üretmeyebilir; aktif muhasebede vergi ayrımı zorunludur. Bu davranış eski alış/stok farklarına olası açıklamadır, her belge için kök neden tespiti değildir. Reset muhasebe durumunu korur; gerçek kullanımdan önce boş mağazada muhasebe aktivasyonu ayrıca onaylanmalıdır.
- Aynı mağaza doğrulanmış şifreli yedekten sonra resetlendi. Yanlış onay, geçersiz yedek anahtarı ve dış mağaza ilişkisi reddedildi. Son bakiyeler sıfır; hesap planı, gider kategorisi ve OWNER korundu. Başka mağaza verileri değişmedi. Eski oturum API'de 401; yeniden girişle eski kasa kimliği 409 döndürdü. Cihaz kaydı korundu, eski offline kimlik bilgisi kaldırıldı.
- Barkod araması mağaza+barkod indeksli yoluna alındı. Katalogda ilişkili kategori, stok ve barkod kapsamı ve kategori sayaçlarının mağaza sınırı güçlendirildi. Klavyeyle/gezinme bağlantısıyla kirli ürün formundan ayrılma uyarısı tarayıcıda doğrulandı.
- Son arayüz turunda 43 yolun 602 taşma kontrolü ve 172 katı axe kombinasyonu geçti; taranan kurallarda bulgu kalmadı. Manuel ekran okuyucu, dokunmatik ve donanım kabulünün yerine geçmez.
- Bu aşama: **62 izole PostgreSQL, 37 birim, 5 hedefli E2E ve 16 offline Chromium testi** geçti. TypeScript, ESLint, Prisma doğrulaması ve 32/32 izole production build başarılı. Önceden kayıtlı fiziksel donanım ve üretim zamanlayıcısı kabul maddeleri açık.
- Kod commit'leri: `6542d4f` reset ve finansal doğrulama; `da137e3` indeksli barkod/katalog kapsamı; `7ca7122` tema ve form koruması; `2eb6882` müşteri kartı kontrastı ve katı erişilebilirlik testi. Canlı reset, migration, push veya deployment yapılmadı.

## Final Production Master — 19–20 Aralık

**Üretime geçiş onaylanmadı.** Kod ve izole doğrulama ilerledi; finansal ve manuel kabul maddeleri açık.

| Alan | Bu turdaki sonuç |
|---|---|
| Canlı mutabakat | Bir mağaza, 6 kapalı kasa: kasa farkı yok. Dengesiz/geçersiz kesin fiş, mizan/yevmiye kontrol farkı, kayıtlı satış KDV ve bilinen satış maliyeti farkı yok. Müşteri kontrol hesabı tutarlı; stok ve tedarikçi kontrol hesaplarında fark var. 477 stok değerlemesi, 2 alış KDV ayrımı ve 1 satış maliyeti bilinmiyor. 15 satış, 4 satış iadesi ve 2 alış için kaynak fiş yok; mağazanın muhasebe aktivasyon tarihi kayıtlı olmadığı için bu belgeler aktivasyon öncesi veya sonrası olarak sınıflandırılamadı. Bu üç kaynak türünde mükerrer kesin fiş bulunmadı. |
| Güvenli inceleme | `node scripts/accounting-audit.mjs` tutarlı salt okunur snapshot alır. `--details` özel operatör çıktısında bakiye farklarını Decimal metni olarak ve en çok 1.000 kaynak belge kimliğini verir; hiçbir yazma yolu yoktur. Önce açılış/aktivasyon ve belge doğrulanmalı; mevcut muhasebe açılış farkı akışı yalnızca hazırlık durumunda ve önkoşulları sağlandığında uygundur. Aktif dönemde otomatik repost veya dengeleme yapılmadı. |
| Performans | İstenen beş veri hacmi oluşturuldu. Dashboard stok sorgusu 20.000 satırdan 1 sonuç satırına indi. SQL süresi 5,697 → 12,601 ms; JSON boyutu 1.977.789 → 905 bayt. Maliyet özeti de SQL'de toplulaştırıldı. Tam ekran/HTTP yük testi değildir. |
| Arayüz ve donanım | Satış geçmişi ciro hesabının durum filtresi ve Decimal farkı düzeltildi. Fişe 58/80 mm termal düzen eklendi; Chromium print media ile 48/72 mm içerik alanı ve Türkçe fiş başlığı doğrulandı. Fiziksel çıktı yok. |
| Yedek ve erişim | Windows günlük işinden izole geri yükleme ve isteğe bağlı olay bildirimi eklendi. 48 public tablo kurtarıldı, 47 iş tablosu migration kontrolünde korundu. Beş rota için üç rol ve katalog izolasyonu E2E geçti. Canlı zamanlayıcı ve bildirim alıcısı kurulmadı. |

**Güncel doğrulama:** 37 birim, 61 gerçek PostgreSQL entegrasyon, 5 hedefli E2E ve 16 offline Chromium testi; TypeScript, ESLint, Prisma validation ve izole Turbopack build (32/32). Eski PIN/cihaz senaryosu dahil değil. pg ve Turbopack dosya izleme uyarıları sürüyor.

**Arayüz matrisi:** 43 yol × 7 genişlik × 2 tema = 602 taşma kontrolü geçti. 172 axe taramasının 79'unda kontrast bulgusu raporlandı; diğer taranan kural türlerinde bulgu yok. Modül bazında filtre/form eksikleri ve WCAG uygunluğu açık.

**Kod commit’leri:** `567206e` salt okunur muhasebe ve ciro filtresi, `d85d3aa` dashboard/performans/yedekleme, `c4e7968` termal düzen ve erişim testleri, `89d0a1e` aktivasyon ve test veri koruması, `4b06eef` POS semantiği ve klavye hedefleri, `0d6c901` gezinme ve ekstre adları, `6c8cfbe` özel mutabakat farkları.

[Güvenlik](SECURITY_AUDIT_REPORT.md) · [Performans](PERFORMANCE_REPORT.md) · [Yedekleme ve kurtarma](BACKUP_AND_RECOVERY_GUIDE.md) · [Manuel kabul](MANUAL_ACCEPTANCE_CHECKLIST.md) · [Üretime geçiş](PRODUCTION_DEPLOYMENT_CHECKLIST.md)

---

## Önceki Ultimate Master Completion özeti

19 Aralık 2026 · **Karar: Üretime geçiş için açık kabul maddeleri var.** Canlıya migration uygulanmadı, deployment veya GitHub push yapılmadı.

## Uygulanan değişiklikler

| Commit | İçerik |
|---|---|
| `ab51ab2` | Yanıtı kaybolan online satışın aynı işlem kimliğiyle doğrulanması ve sekmeler arası sepet sürümü düzeltmesi. |
| `b40b2da` | Dört online ödeme türü için satış/stok/kasa/yevmiye mutabakatı; eşzamanlı offline alındı kaydında atomik çakışma yönetimi; gerçek PostgreSQL entegrasyonu ve geri yükleme çalıştırıcısı. |
| `60480ed`, `c5fbebf` | Aktif ve azalan stok seçimleri; klavye seçimi, tersine çevirme ve sütun tercihlerinin yeniden yüklemede kalıcılığı. |

## Bu turda doğrulananlar

- **37 birim, 1 migration uyumluluk, 61 gerçek PostgreSQL entegrasyon ve 16 offline Chromium testi.** Prisma Dev altında dashboard sorgusunda PostgreSQL protokol hatası görüldü. Aynı paket gerçek PostgreSQL 18'de çalıştırılınca eşzamanlı offline alındı yazımındaki tekil anahtar yarışı tespit edildi; düzeltmeden sonra 61 senaryo geçti. pg eşzamanlı sorgu deprecation uyarısı sürüyor.
- **4 güncel E2E senaryosu:** Dört online ödeme türü, yanıt kaybı ve iki sekme aynı satış için tek stok hareketi ve tek dengeli satış fişi; tahsilat dağılımına göre kasa hareketleri ve veresiye müşteri bakiyesi; iki parola sıfırlama akışı; alış, tedarikçi iadesi, ürün seçimleri, sütun tercihi ve 390 px ekran. Kart ödemesi simülasyondur, gerçek terminal testi değildir. Eski cihaz/PIN bağımlı ayrı E2E senaryosu çalıştırılmadı.
- **Muhasebe:** E2E satışların borç/alacak farkının sıfır olduğunu doğruladı. Mevcut entegrasyon paketi ayrıca mizan/devir sınırı, dengesiz fiş tespiti, ağırlıklı ortalama maliyet, KDV, satış ve tedarikçi iadeleri, cari hesap ve rollback senaryolarını kapsıyor. Tüm canlı muhasebe hareketleri ve hesap eşlemeleri mutabık sayılmaz. Canlı rakamlara veya yuvarlama kurallarına değişiklik yapılmadı.
- **Şema ve RLS:** Prisma validate ve izole ortamda 41 migration uygulaması başarılı. Yapılandırılmış Supabase veritabanında salt okunur migration status 41 migration ile şemayı güncel gösterdi; önceki iki bekleyen migration notu artık güncel değil. Salt okunur katalog kontrolünde 48 public tablonun tamamında RLS etkin, public policy sayısı sıfır. Bu metadata kontrolü, tarayıcı rolleriyle baştan sona bir yetki matrisi testi değildir.
- **Yedek:** Yapay mağaza verisi içeren PostgreSQL 18 kaynağından günlük şifreli yedek üretildi ve ayrı PostgreSQL kümesine geri yüklendi. 48 public tablo görüldü; migration doğrulamasında mevcut 47 iş tablosunun satır değerleri korundu. Çalıştırma: `node scripts/test-procurement.mjs --backup-restore`. Üretim zamanlayıcısı kurulmadı.
- **Derleme:** TypeScript, ESLint (üretilen test çıktı dizini hariç) ve izole Turbopack production build (32/32) geçti.

## Manuel kabul ve açık işler

- [ ] Harici kimlik ve rol matrisiyle yetki doğrulaması; kasa, maliyet ve rapor erişimini gerçek kullanıcılarla karşılaştırma; büyük veri üzerinde sorgu planı ve N+1 denetimini tamamlama.
- [ ] Fiziksel barkod okuyucu, fiş/etiket yazıcı, gerçek POS terminali, dokunmatik cihazlar ve iki farklı fiziksel cihazın offline kuyruk izolasyonu. Çift tıklamaya özel tarayıcı senaryosu açık.
- [ ] Mizan ve büyük defteri canlı dönem için cari ekstreler, KDV ve iade kayıtlarıyla bağımsız olarak mutabık kılma. Yapay veri sonuçları canlı finansal onay değildir.
- [ ] Otomatik yedekleme zamanlayıcısını üretim makinesinde kurup ilk işi ve uyarı kanalını denetleme; farklı makineden anahtar kurtarma ve public dışı hizmetler dahil felaket tatbikatı. Prosedür: [Yedekleme ve kurtarma](docs/backup-recovery.md).
- [ ] Tüm ekranlarda eksik filtre, tüm form hata/başarı durumları, kaydedilmemiş değişiklik ve tarayıcı geri düğmesi davranışı, kontrast ve ekran okuyucu kabulü. Ürün ekranındaki doğrulama bu listenin tamamı değildir.

SKT/PARTİ/FEFO değişmedi. Offline kapsamı acil nakit ve veresiye POS satışları olarak korundu.
