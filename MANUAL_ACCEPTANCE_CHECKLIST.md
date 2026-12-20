# Manuel kabul listesi

| Açık kabul | Beklenen sonuç |
|---|---|
| USB HID barkod okuyucu | Sayısal barkod, baştaki sıfır, Enter son eki, hızlı ardışık okuma, ikinci barkod ve koli barkodu doğru ürüne gider; her tarama bir kez işlenir. |
| 58 mm termal | Sürücüde 58 mm kâğıt ve %100 ölçek. 48 mm içerik, uzun ürün adı, tutarlar, KDV, indirim, para üstü ve iade metni kesilmez. |
| 80 mm termal | Sürücüde 80 mm kâğıt ve %100 ölçek. 72 mm içerik, çok satırlı fiş ve Türkçe `ÇĞİÖŞÜçğıöşü` okunur. |
| Yazdırma hatası ve yeniden yazdırma | Kâğıt bittiğinde, yazıcı bağlantısı kesildiğinde veya diyalog iptal edildiğinde aynı fişi satış geçmişinden tekrar açın. Aynı işlem numarası korunmalı; yeni satış, tahsilat, stok veya çekmece tetiklemesi oluşmamalı. Sürücüdeki yazdırma sonucu ayrıca gözlenmeli. |
| Kart terminali | Mevcut uygulama simülasyon kullandığı için gerçek tahsilat kabulü verilmez. Entegrasyon kurulursa test terminaliyle başarılı ödeme, ret, iptal ve yanıt kaybı mutabakatı yapılır. |
| İki fiziksel cihaz | Ağ kesintisi, kapatıp açma, ayrı mağaza/kullanıcı/cihaz kuyrukları ve yeniden bağlandığında tek aktarım. |
| Mobil ve yardımcı teknoloji | Dokunmatik, ekran okuyucu, kontrast, odak sırası, geri düğmesi ve her formun hata/başarı durumları. |

Fiziksel maddeler gerçekleştirilmedi. Tarayıcıda termal yerleşimi doğrulamak, kâğıt veya sürücü kabulü değildir.

## Kasa çekmecesi — teknik değerlendirme

RJ11 çekmece çoğunlukla uyumlu termal yazıcının tetik çıkışına bağlıdır; tarayıcıdaki yazdırma önizlemesi çekmece kontrolü sunmaz. Önce yazıcı/çekmece gerilim ve üretici uyumluluğu, sonra yerel POS sürücüsünün yetkili yapılandırması doğrulanmalı. Bu sürüm otomatik çekmece açma komutu göndermiyor. Fiziksel kabulde başarılı nakit işlem, iptal/başarısız işlem, kart/veresiye ve yeniden yazdırma ayrımı denenmeli; yeniden yazdırma veya retry istemeden çekmeceyi tekrar açmamalı. Gerçek tetik (veya kasa operatörünün onaylı manuel yöntemi) görülmeden bu test başarılı sayılamaz.
