# Akıllı Bakkal — günlük kullanım

Bu kılavuz yerel sürümü anlatır. Yeni ekranlar için ilgili veritabanı güncellemeleri gerekir.

## Satış ve kasa

1. Kasa açılışında saydığınız nakdi girin. POS’ta doğru sepeti ve müşteriyi kontrol edin.
2. İnternet varken nakit, kart, veresiye veya çoklu ödeme seçilebilir. Kesintide yalnız nakit ve veresiye kullanılabilir. Kesinti öncesi bu tarayıcıda katalog ve açık kasa hazırlanmış olmalı.
3. Bağlantı döndüğünde bekleyen işlemleri kontrol edin. Sonucu belirsiz işlemi yeni satış olarak tekrar girmeyin. Tarayıcı verilerini silmeyin. Ayrıntılar: [Kesintiden kurtarma](offline-recovery.md).
4. Kapanıştan önce **tüm cihazların** bekleyen satışlarını aktarın. Tarayıcı yalnız kendi yerel kuyruğunu görebilir. Sayılan tutarı girin. Fark varsa yetkili kullanıcı açıklama girmelidir.

## Alış ve tedarikçi iadesi

1. Alış faturaları → Satın alma siparişleri: numara, tedarikçi, beklenen tarih ve temel miktarlarla taslak oluşturun. Onay stok veya borç yaratmaz.
2. Teslim al ve fatura kaydet: gelmeyen satırları kaldırın, kısmi miktarları düzeltin. Ambalaj seçildiğinde adedi ve ambalaj başına fiyatı girin. Fatura numarası, KDV, fiyat türü, iskonto ve ödemeyi kontrol edin. Kalan siparişi iptal etmek geçmiş faturaları geri almaz.
3. Tedarikçi detayında alış faturasının ilgili satırını açın. **İade et** bölümüne iade belgesi numarası ve temel birim miktarını yazın. Bir kolide 6 adet varsa 1 koli iadesi için 6 adet girin. Her satır ayrı kaydedilir. Aynı satırda yeni bir kısmi iade için farklı belge numarası kullanın.
4. İade stok ve borcu azaltır; tedarikçi borcunu aşan kısım alacak olur. Nakit iade tahsil edilmiş sayılmaz. Ekstreyi ve muhasebe fişini kontrol edin. Eski, KDV ayrımı olmayan veya fişi bulunmayan alışları manuel stok çıkışıyla taklit etmeyin.
5. Örnek: KDV hariç 10 TL ve %20 KDV ile 3 adet vadeli alış 36 TL borç yaratır. Bir adedin iadesinden sonra 24 TL kalır. Stok çıkış değeri güncel ortalama maliyete bağlıdır.

## Ürün, stok ve fiyat

- Ürünler → Excel / CSV aktar: şablonu indirin, örnek satırı değiştirin. Barkod hücrelerini **metin** olarak tutun. İlk çalışma sayfası, en fazla 100 veri satırı ve 1 MB desteklenir. Sütunları eşleyin ve önizleyin. Mevcut temel barkod adı, KDV’yi ve satış fiyatını günceller. Yeni barkod yeni adet ürünü oluşturur; aynı isim birleştirme ölçütü değildir.
- Aktarım miktar veya maliyet yüklemez. Alış, [stok sayımı](stock-counts.md), [fire](stock-waste.md) ve [ambalaj](product-packages.md) işlemlerini ilgili ekrandan yapın.
- Yeni ürün ekranında işletme içi barkod üretebilirsiniz. Bu kod harici tescil değildir. Raf etiketleri ekranında A4 veya termal ölçü seçin; ilk baskıyı tek etiketle sınayın.
- Stok analizinde tedarik günü ve güvenlik stoğunu girin. Tarihsiz, gecikmiş ve seçilen süreden sonraki açık teslimatlar öneriden düşülmez. Taslak hazırlamak satın alma yapmaz.

## Plan ve raporlar

- Kasa → Aylık bütçe: ayı seçin, gider kategorisine bütçe girin. Sabit kutusu boşsa değişkendir. Tekrarla, sonraki aya taslak taşır. Gerçek ödeme için gider kaydı gerekir.
- Tahmini başabaş cirosu = planlanan sabit gider / katkı payı oranı. Örneğin 10.000 TL ve %25 için 40.000 TL. Oran kullanıcı varsayımıdır.
- Gösterge paneli → İşletme analizi: satış hacmi iade düşülmeden gösterilir. Maliyeti eksik ürünlerin kârı bilinmiyor olarak kalır. Öneriler kendiliğinden işlem yapmaz.
- Muhasebe → tarih aralığı: mizan, yevmiye, büyük defter veya finansal özet seçin. Büyük defter bakiyesi devri içerir. Yevmiye ve defterde 20.000 satırı aşarsanız daha kısa dönem seçin. Bunlar iç yönetim çıktılarıdır.
- OWNER: Muhasebe → Yedekleme ve kurtarma durumu. Son doğrulamayı kontrol edin. [Yedekleme ve kurtarma](backup-recovery.md). Canlı geri yükleme ayrıca onay gerektirir.
