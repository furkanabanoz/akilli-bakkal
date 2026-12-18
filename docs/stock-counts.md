# Taslak ve onaylı stok sayımı

Ürünler → Stok sayımları. OWNER ve MANAGER erişebilir. Tüm aktif ürünler veya tek kategori için taslak açılır (belge başına 2000 ürün sınırı). Beklenen miktar taslak başlangıcındaki stoktur; taslak ve sayılan miktarları kaydetmek gerçek stok/kasa/cari/muhasebe hareketi oluşturmaz.

Ürün adı veya barkodla satır bulunur. Sıfır dahil fiziksel miktar kaydedilir. Adet ürünleri tam sayı olmalıdır. Finansal stok takibinde sayım fazlası varsa onaylanmış birim maliyet girilmelidir; bilinmeyen maliyet otomatik sıfır varsayılmaz. Fark raporu CSV indirilebilir. İlk 100 eşleşme ekrana gelir; filtre bütün sayım belgesinin onay kapsamını daraltmaz.

Onay tek transaction içindedir: mevcut stok kontrolü, mevcut stok değerleme servisi, stok hareketi, mevcut dengeli muhasebe fişi ve belge durumu birlikte tamamlanır. Herhangi bir satır başarısızsa tüm belge geri alınır. Aynı belgeyi iki sekmede onaylama/retry tekrar hareket oluşturmaz. Taslak satır güncellemesi sürüm kontrolüyle korunur.

Arada satış/alış/fire gibi stok değişmişse onay bloke olur. “Güncel stoğu al; yeniden say” sayılan değeri temizler; kullanıcı yeniden fiziksel sayım yapar. Sistem eski sayımı yeni stok üstüne sessizce yazmaz. Sayımdan önce tüm cihazlardaki offline satışlar aktarılmalıdır; sunucu bağlantısız başka tarayıcıların bekleyen satışlarını göremez. Açık onay kutusu bu operasyonel kontrolü de içerir.

Onaylanmış belge düzenlenmez; yanlış sayım yeni bir sayım belgesiyle düzeltilir. İptal sadece taslak durumunu değiştirir, geçmişi silmez. Gerçek veritabanında geliştirme amaçlı sayım veya stok düzeltmesi oluşturulmadı.

Migration: `20261218040000_add_stock_count_drafts`; iki yeni tablo, yeni tablolarda FK/check/unique/index. Önceki iş tablolarında kolon/veri değişikliği yok. Yeni tablolardaki durum/miktar CHECK constraint'leri Prisma tarafından modellenmeyen ek DB korumalarıdır.

Kalan stok aşaması: ayrıntılı fire nedenleri, opsiyonel parti/SKT/FEFO, ambalaj dönüşümleri, sipariş önerileri ve hareketsiz stok. Bu sayım alt aşaması bütün stok master kapsamının tamamlandığı anlamına gelmez. Ek additive migration `20261218050000_snapshot_stock_count_products` ürün adı ve birimi için nullable snapshot alanları ekler; geçmiş satırlar tahmini bilgilerle doldurulmaz. Ürünün sonradan adı değiştirilse bile sayım adı/birimi korunur. Birim değişmişse veya eski taslakta snapshot eksikse onay için açık yeniden sayım gerekir.
