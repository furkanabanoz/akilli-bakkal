# Smart Retail — Alış faturası dosya aktarımı

İlk aşama: /purchases ekranında "Dosyadan fatura kalemlerini aktar". Ayrı finansal işleyici veya migration yok. Önizleme sadece mevcut fatura formuna kalem ekler; tedarikçi, belge numarası, tarih, ödeme ve son kayıt eski işlem akışına tabidir.

- CSV (; , tab |), XLSX, TXT/TSV, yapıştırılmış tablo; 2 MB, 100 kalem sınırı. Excel barkodları metin olmalı.
- Başlıklar: Ürün adı veya Barkod, Miktar, Birim alış fiyatı; KDV, Fiyat türü, İskonto (tutar) opsiyonel sütunlar. KDV ve fiyat türü önizlemede zorunlu; boş iskonto 0. Binlik ayırıcılar otomatik tahmin edilmez.
- Tam barkod veya birebir ürün adı; bilinmeyen barkoddan isim tahmini yapılmaz. Koli barkodu tanınırsa geçerli koli eşleşir. Kullanıcı kayıtlı ürünü elle seçebilir. Aynı ürünün iki farklı kalemi otomatik birleştirilmez.
- Alış faturası taslağına eklerken eşleşmeyen, geçersiz ve mükerrer kalemler engellenir; kullanıcı açıkça satırı atlayabilir.
- Kaydetmeden önce bütün miktarları, net maliyetleri ve belge genel toplamını doğrulayın. Belge bilgileri ve ödeme elle girilir. PDF/fotoğraf OCR ve UBL-TR XML henüz desteklenmez; eksik ürünlerin otomatik katalog oluşturması yok.
- Canlı veritabanına migration/demonstrasyon satışı gerektirmez.

Sonraki ürün işleri: UBL-TR fatura belgesinden kontrollü aktarım, erken maliyet/raf etiketi bağlantısı, donanım kurulum merkezi, müşteri sadakati, sipariş yönetimi, banka/POS mutabakatı ve şube/depo mimarisi. Ücretli servis ve SKT/PARTİ/FEFO eklenmez.
