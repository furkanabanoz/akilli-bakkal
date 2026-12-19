# Akıllı Bakkal — Ultimate Master Completion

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
