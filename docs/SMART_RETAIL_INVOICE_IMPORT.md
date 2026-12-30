# Smart Retail — Alış faturası dosya aktarımı

İlk aşama: /purchases ekranında "Dosyadan fatura kalemlerini aktar". Ayrı finansal işleyici veya migration yok. Önizleme sadece mevcut fatura formuna kalem ekler; tedarikçi, belge numarası, tarih, ödeme ve son kayıt eski işlem akışına tabidir.

- CSV (; , tab |), XLSX, TXT/TSV, yapıştırılmış tablo; 2 MB, 100 kalem sınırı. Excel barkodları metin olmalı.
- Başlıklar: Ürün adı veya Barkod, Miktar, Birim alış fiyatı; KDV, Fiyat türü, İskonto (tutar) opsiyonel sütunlar. KDV ve fiyat türü önizlemede zorunlu; boş iskonto 0. Binlik ayırıcılar otomatik tahmin edilmez.
- Tam barkod veya birebir ürün adı; bilinmeyen barkoddan isim tahmini yapılmaz. Koli barkodu tanınırsa geçerli koli eşleşir. Kullanıcı kayıtlı ürünü elle seçebilir. Aynı ürünün iki farklı kalemi otomatik birleştirilmez.
- Alış faturası taslağına eklerken eşleşmeyen, geçersiz ve mükerrer kalemler engellenir; kullanıcı açıkça satırı atlayabilir.
- Kaydetmeden önce bütün miktarları, net maliyetleri ve belge genel toplamını doğrulayın. Belge bilgileri ve ödeme elle girilir. PDF/fotoğraf OCR henüz desteklenmez; eksik ürünlerin otomatik katalog oluşturması yok.
- Canlı veritabanına migration/demonstrasyon satışı gerektirmez.

Sonraki ürün işleri: erken maliyet/raf etiketi bağlantısı, donanım kurulum merkezi, müşteri sadakati, sipariş yönetimi, banka/POS mutabakatı ve şube/depo mimarisi. Ücretli servis ve SKT/PARTİ/FEFO eklenmez.

## İkinci aşama — kontrollü UBL XML

TRY/SATIS, tek standart KDV satırı, birim başına fiyat ve satır iskontosu olan basit Invoice belgeleri desteklenir. XML alanları ve belge genel toplamı yeniden hesaplanarak doğrulanır; iade, özel vergi, tevkifat, döviz, ek ücret ve yuvarlama farkı içeren belgeler otomatik aktarılmaz. Tüm kalemler eşleşmeli, tutar aynı olmalı, kullanıcı miktar ve birimleri kontrol ettiğini işaretlemelidir. Fatura numarası/tarihi aktarılır, tedarikçi yalnız birebir tek eşleşmede seçilir. Bu özellik e-fatura düzenleme veya resmi belge doğrulama servisi değildir.

Kayıt sonrasında ve fatura geçmişinde "Fiyat ve marj önizlemesi" bağlantısı yalnız ilgili faturanın ürünlerini mevcut Toplu satış fiyatı ekranında seçer. Güncel maliyetlerden hedef marj önizlemesi, açık onay ve ardından değişen ürünlere raf etiketi yazdırma mevcut güvenli fiyat akışını kullanır.

## Mükerrer alış belgesi koruması

Bağımsız alışta aynı mağaza, tedarikçi, tarih ve büyük/küçük harf duyarsız fatura numarası ile ikinci kayıt engellenir. Mevcut işlem anahtarıyla birebir tekrar önceki kaydı döndürmeye devam eder. Kontrol mevcut mağaza stok değerleme kilidi altında ve herhangi bir finans/stok yazmasından önce gerçekleşir. Fatura tarihi/numarası boş olan eski belgeler veya farklı tarihli kayıtlar eşleştirilmez; sipariş teslimleri mevcut siparişe özgü kontrolünü korur.
