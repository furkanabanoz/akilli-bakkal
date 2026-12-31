# POS mutabakat önizlemesi

Muhasebe yönetimi → POS mutabakat önizlemesi. OWNER/MANAGER, kendi mağazasının 108 hesabındaki kesinleşmiş işlemleri Türkiye işlem gününe göre en fazla 366 günlük aralıkta görür. Satış, satış iadesi ve müşteri tahsilatı kaynaklı borç/alacak hareketleri net kart işlem toplamını oluşturur; diğer kaynaklar (ör. açılış/manuel) ayrı gösterilir. Bu bir defter kontrolüdür, banka tarafından doğrulanan işlem listesi değildir. Muhasebenin dönem başından itibaren aktif olmadığı veya geleceği kapsayan aralıklarda dış tutar karşılaştırması kapalıdır. Bugünün kapanışı henüz tamamlanmamış olabilir.

Aynı tarih/cihaz kapsamındaki harici POS raporunun komisyon öncesi netini girin. Defter eksi harici rapor farkı kuruş hassasiyetinde hesaplanır; negatif tutar (iadelerin yüksek olması) desteklenir. Binlik ayırıcı kabul edilmez. Tutar tarayıcı belleğinde kalır; muhasebe yazması, saklama, yüklenen dosya, banka API çağrısı, ödeme, komisyon veya mahsup yoktur. Sıfır fark banka mutabakatının kesinleştiği anlamına gelmez. Valör/komisyon, tekil işlem eşleştirme ve banka ekstresi aktarımı ayrı aşamadır.

Şema/migration gerektirmez. Canlı finansal veri üzerinde test yapılmaz.
