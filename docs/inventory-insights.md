# Stok analizi

Ürünler → Stok analizi, yalnızca OWNER/MANAGER. Mağaza kapsamlı ürün/kategori/barkod filtreleri ve 50 satırlı sayfalama vardır. Ekran yalnızca okur; sipariş, stok, kasa veya muhasebe hareketi oluşturmaz.

Türkiye takvim günleriyle 7/30/60/90 günlük net miktarlar hesaplanır. 7/30/90 ekranda gösterilir; 60 gün hareketsizlik sınıflamasında kullanılır. İptal satışlar ve gelecek tarihli kayıtlar dahil edilmez. Her satış satırından bugüne kadarki iade miktarı düşülür; bu, dönem içindeki iade nakit akışı raporu değildir. Herhangi bir satırda satılandan fazla iade görülürse veri incelemesi gösterilir; tutarsızlık sıfıra bastırılmaz.

Günlük 30 günlük hız ve yaklaşık stok karşılama ancak en az 30 günlük kullanılabilir kayıt geçmişinde gösterilir. Kaydedilmiş ilk satış ve ürün oluşturma tarihinin daha yenisi konservatif başlangıç kabul edilir; sistem dışı eski geçmiş varsayılmaz. Net talep sıfırsa “sonsuz gün” değil “Tahmin yok” gösterilir. Hareketsizlik sınıfları ancak ilgili 30/60/90 günlük geçmiş mevcutsa gösterilir.

Stok değeri yalnızca Inventory.inventoryValue'dan alınır; maliyet bilinmiyorsa güncel alış fiyatıyla geçmiş maliyet uydurulmaz. Bu ekran stok devir hızı için gerekli tarihsel ortalama envanter verisi bulunmadığından devir oranı veya kesin mevsimsel tahmin iddiasında bulunmaz.

Sipariş hesaplayıcısı Decimal kullanır: max(minimum stok, günlük talep × tedarik günü + güvenlik stoğu) − mevcut stok − açık sipariş. Adet tam sayıya, diğer temel birimler 3 ondalığa yukarı yuvarlanır. Tedarik/açık sipariş/güvenlik verisi yoksa sonuç NULL kalır; sıfır varsayılmaz. Şimdiki ekranda bu tedarik verileri henüz bağlı olmadığından kesin sipariş önerisi ve otomatik satın alma yoktur. Sipariş/tedarik aşamasında hesaplayıcı bağlanacaktır.

Doğrulama: 4 saf Decimal/eksik veri testi ve 2 izole PostgreSQL testi başarılı; Türkiye gece sınırı, iade/iptal/gelecek tarih, mağaza izolasyonu, 50+1 sayfalama, hareketsizlik ve bozuk iade verisi. Migration gerekmedi. Gerçek veritabanında test satışları oluşturulmadı.
