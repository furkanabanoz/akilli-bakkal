# Müşteri büyüme merkezi

- Müşteri hesapları → Müşteri büyüme merkezi.
- Aktif müşteri segmentleri, 30/90 günlük alışveriş davranışlarından dinamik olarak hesaplanır.
- Net 90 günlük alışveriş, o dönemdeki geçerli fişlerden fişe bağlı işlenmiş iadelerin düşülmesidir; tahsilat, kazanç veya dönem muhasebesi değildir. Tamamen iade edilen ve iptal edilen fişler sayılmaz.
- Ürün tercihleri, aktif ürünler için net pozitif miktar içeren farklı fiş sayısına göre sıralanır. Farklı ürün birimleri toplanmaz.
- Arama ve filtreler veritabanı üzerinde çalışır; 25 kayıtlı sayfalama. Grup ataması yalnızca açıkça seçilen gruplandırılmamış aktif müşterileri kapsar. Yetki, mağaza, abonelik kontrolü ve denetim izi vardır. Çakışma olursa tüm işlem geri alınır.
- Segmentler müşteri grubunu otomatik değiştirmez. Grup etiketi otomatik POS indirimi, sadakat puanı veya pazarlama izni değildir. Genel kampanyalar mevcut kampanya motoruyla yönetilir.
- Şema, migration, kasa/ödeme veya finansal yevmiye kodu değişmez. Fiziksel cihaz, reklam ve mesaj servisi kullanılmaz.
