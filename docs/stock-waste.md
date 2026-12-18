# Fire ve zayi

Ürün stok ekranındaki mevcut satış dışı çıkış formu korunur. Ayrıntılı nedenler: bozulma, SKT, kırılma, hasar, kayıp, hırsızlık ve diğer fire/zayi. Ayrıntı stok hareketinin notunda sabit bir `[ZAYI:KOD]` önekiyle saklanır. Diğer fire için açıklama zorunludur. Eski genel nedenler desteklenmeye devam eder; genel `OTHER` için mevcut finansal değerleme kısıtlaması kaldırılmadı.

Stok miktarı, birim maliyet, değer değişimi, tarih ve personel mevcut StockMovement içinde kalır. Bilinmeyen eski maliyet sıfır varsayılmaz; geçmiş ekranında “Değerleme bilinmiyor” gösterilir. Kullanılan hesaplar/değerleme algoritması değiştirilmedi. Fire satış değildir ve müşteri borcu oluşturmaz.

Form işlem UUID'si, mağaza kapsamlı advisory lock ve tekil AuditEvent kimliğiyle idempotent işlenir. Aynı isteğin paralel/tekrar gönderimi aynı hareketi döndürür; miktar/neden/not/ürün/personel değiştirilmiş tekrar reddedilir. Stok düşümü, mevcut muhasebe fişi ve audit aynı transaction içindedir. Negatif stok engeli korunur. OWNER/MANAGER sunucu ve servis katmanında doğrulanır; offline fire oluşturulmaz.

Şema/migration gerekmiyor. Gerçek veritabanında test fire işlemi oluşturulmadı. 2 yeni PostgreSQL güvenlik/geri alma testi, mevcut valued damage/count muhasebe regresyonu ve 2 saf neden eşleme testi geçti. Arayüzün tam tarayıcı regresyonu son aşamada yapılacak.
