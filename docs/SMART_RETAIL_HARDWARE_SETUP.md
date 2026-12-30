# Smart Retail — Cihaz ve ödeme kurulumu

Mevcut OWNER/MANAGER /sales/payment-terminal ekranı genişletildi. Harici banka POS yapılandırması ve manuel kart tahsilatı olduğu gibi korunur; cihaz/ödeme kurulumu bağlantısı satış noktasından erişilebilir.

- Barkod okuyucu için örnek EAN-13 ve klavye/HID girdi doğrulaması. Okunan girdinin örnek kodla uyuşmasını ve mümkünse EAN kontrol basamağını gösterir. Cihaz türünü otomatik tespit etmez.
- 58/80 mm termal yazıcı için açıkça deneme olarak işaretli örnek fiş, Türkçe karakter ve örnek kod.
- Raf etiketi yazıcısı için 50 mm deneme etiketi ve gerçek ürün etiketlerine bağlantı.
- Yazdırma tarayıcının normal yazdırma arayüzünden, kullanıcı tarafından başlatılır. Üretilen belge sentetik veridir, hiçbir ticari kayıt veya ödeme oluşturmaz.
- Banka POS, ESC/POS, tartı protokolü otomatik bağlantıları henüz yok. Fiziksel donanım üzerinde ölçüm yapılmadı.

Şema, migration veya yeni ücretli servis yok.
