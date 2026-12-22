# Finansal değişmezler

- Kesinleşmiş fişte borç ve alacak eşittir. Para hesaplarında mevcut Decimal yaklaşımını ve para yuvarlama kurallarını koru.
- Stok, kasa, banka, müşteri/tedarikçi cari ve yevmiye kayıtları aynı işletme işlemini tutarlı biçimde yansıtır; ilgili yazmalar atomiktir. Mağaza kapsamı her kayıt ve referansta korunur.
- Aynı komut ikinci kez kayıt oluşturmaz; tekrar ve eşzamanlı istekler aynı sonucu alır. Aynı anahtar farklı içerikle gelirse çakışma bildirilir.
- Kesinleşmiş kayıt iz bırakmadan silinmez/değişmez; iptal ve düzeltme uygun ters kayıtla yapılır. Kapalı dönem ve tarihleme sınırı eşzamanlı yazmalarda da korunur.
- Negatif cari bakiye otomatik sipariş avansı değildir; avans ve mahsup ayrı kaynak ve hareketlerle izlenir. Açılış/devir, iade, KDV ve maliyet kuralı değişikliğinde Agent 06 incelemesi gerekir.
