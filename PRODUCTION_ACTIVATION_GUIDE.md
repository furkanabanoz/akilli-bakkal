# Akıllı Bakkal v1.0 — üretim aktivasyonu

**Bu rehber bir canlı işlem onayı değildir.** Prova yalnızca geçici PostgreSQL üzerinde yapıldı. Canlı reset, muhasebe durum değişikliği, migration, push ve deployment yapılmadı.

## Muhasebe modları ve açılış sırası

| Durum | Davranış |
|---|---|
| `LEGACY` | Eski çalışma modu. Başlangıç ürünleri/sayım miktarı eklenebilir; tarihsel KDV'siz alışlar ve değerlenmemiş stok olabilir. Gerçek işleme başlamadan açılış hazırlığı tamamlanır. |
| `PREPARING` | Satış ve diğer operasyonel finansal hareketler durur. OWNER miktarı mevcut sayımla karşılaştırıp stok maliyetini girer; 153, 120 ve 320 farklarını, ayrıca 100, 102 ve 108 teyitlerini ayrı ayrı kesinleştirir. Hazırlıkta yeni ürün açma yolu kullanılmaz. |
| `ACTIVE` | Geçerli varsayılan hesaplar, dengeli kesin fişler, değerlenmiş stok, mutabık cariler ve teyit edilmiş 100/102/108 bakiyeleri gerekir. Ürün başlangıç stoğu doğrudan girilmez; normal alış/değerlenmiş stok işlemi kullanılır. |

Reset muhasebe modunu değiştirmez. Bu mağaza LEGACY ise, elde mevcut gerçek açılış stoğu varsa **ürünleri ve sayılan miktarları LEGACY'de bakım sürerken** girin; sonra PREPARING'e geçip maliyet/mutabakat tamamlanınca ACTIVE yapın. Açılış verisi yoksa boş mağaza sıfır 100/102/108 beyanıyla aktive edilebilir. İlk gerçek mal alımı açılış bakiyesi değildir ve normal alış olarak kaydedilir.

### OWNER açılış kontrolü

1. Açık kasa olmamalı. Varsayılan hesap planını başlatın. Aktivasyon eksik standart hesapları oluşturur; yanlış tipte veya pasif standart hesabı sessizce düzeltmez, işlemi reddeder.
2. Ürün başına fiziksel miktar ve belgelenmiş birim maliyeti doğrulayın. Pozitif stok için sıfır maliyet kabul edilmez. Stok değerleme ve 153 mutabakatı iki ayrı adımdır.
3. 100 kasa, 102 banka ve 108 bekleyen POS bakiyesini dekont/sayım ile doğrulayın. Her sıfır olmayan fark için ilgili teyit ve gerekçe verin; sıfır olanları aktivasyonda açıkça sıfır beyan edin.
4. 120 müşteri alacağı ve 320 tedarikçi borcunu alt hesaplarla eşleştirin. Hazırlıkta OWNER, **Muhasebe → Müşteri ve tedarikçi devir bakiyeleri** bölümünden tek cari veya en fazla 100 CSV satırı önizleyip kaydedebilir. CSV şeması `type;id;balance`; tür `CUSTOMER` ya da `SUPPLIER`, kimlik ilgili cari sayfasından, tutar negatif olmayan TL hedef bakiyesidir. Mevcut cari hareketleri olan veya doğrulanmamış bakiye taşıyan kayıtlar reddedilir. Düzeltmede aynı cariye yeni hedef verilir; fark alt deftere ve 120/320 karşısında 500 hesabına yazılır. Önceki fiş silinmez. 500 kullanımı işletmenin açılış belgesiyle doğrulanmalı; negatif devir/avans veya farklı karşı hesap gerekiyorsa bu aracı kullanarak zorlamayın.
5. Karşı hesaplar belgeye göre seçilir. Testte sermaye için **500** kullanıldı; üretimde bir özkaynak/borç hesabını otomatik olarak varsaymayın. Mizan borç/alacak farkı ve stok/cariler farkı sıfır olmalıdır.
6. Kasa/banka/POS nihai bakiyesini girip bir kez onaylayın. Başarısız aktivasyon açıklığı giderilene kadar PREPARING'i korur. Yanlış açılışta önce ilgili açılış fişini ve gerekirse stok değerlemesini mevcut ters kayıt kontrolleriyle geri alın; PREPARING iptali bunu doğrular. ACTIVE sonrası mod elle geriye çekilmez.

## Uygulanacak geçiş sırası

| Adım | Kabul | Başarısızlık veya geri dönüş |
|---|---|---|
| 1. Bakım ve kuyruk | Satış, alış ve cihaz işlemleri durduruldu. Her fiziksel cihazın bekleyen kuyruğu ayrı incelendi; gerçek satış beklemiyor. | Kuyruğun niteliği veya kaynağı belirsizse ilerlemeyin. Reset yerel IndexedDB'yi silmez. |
| 2. Şifreli yedek | Arşiv doğrulaması ve ayrı PostgreSQL'de test restore kaydı mevcut. Anahtar arşivden ayrı ve erişilebilir. | Arşiv veya anahtar doğrulanmıyorsa reset yok. [Kurtarma planı](BACKUP_AND_RECOVERY_GUIDE.md). |
| 3. Dry-run | [Reset rehberindeki](PRODUCTION_DATA_RESET_GUIDE.md) açık hedef ve mağazayla sayılar ve kapsam doğrulandı. | Çapraz mağaza referansı, beklenmeyen tablo/sayı veya yanlış hedefte durun; kapsamı gevşetmeyin. |
| 4. Onay | Yetkili, yedek kimliğini, mağazayı, dry-run sonucunu ve bakım penceresini yazılı onayladı. | Onay yoksa yazma yok. Yeni plan çıkarsa yeniden inceleyin. |
| 5. Reset | Yedek üretip doğrulayan transaction başarılı. Sıfır kalan sayılar, OWNER erişimi ve diğer mağazalar kontrol edildi. | Hata rollback olur. Commit sonrası şüphede yazmaları kapalı tutun; yedeği ayrı hedefte kurtarıp etkileri inceleyin. |
| 6. Muhasebe hazırlığı | Mağaza modu, hesap planı ve açılış belgesi envanteri hazır. Boş, sıfır açılışta PREPARING → ACTIVE tamamlanabilir. | Pozitif açılış verisi varsa ACTIVE düğmesine basmayın; 7–8'i önce tamamlayın. |
| 7. Gerçek ürün ve fiyat | Barkod, birim, KDV ve fiyat örneklemesi. Başlangıç stoğu olacak ürünler LEGACY'de, operasyon kapalıyken kaydedildi. | Yanlış kart/fiyatı pilot başlamadan düzeltin; açılış miktarı ile normal alış karıştırılmasın. |
| 8. Açılışlar ve ACTIVE | Yukarıdaki OWNER kontrolleri; 100/102/108 teyidi, stok/cari/sermaye farkları sıfır. ACTIVE ve tek aktivasyon denetim olayı. | Eksik hesap, tutar veya cari içe aktarma engelinde operasyon açılmaz. PREPARING iptali gerekiyorsa önce ters kayıtlar. |
| 9. Fiziksel kabul | [Manuel liste](MANUAL_ACCEPTANCE_CHECKLIST.md): USB okuyucu, termal çıktı, dokunmatik ve cihaz bazlı offline. | Başarısız cihazı pilot kapsamına almayın. Kart simülasyonu, gerçek terminal tahsilatı değildir. |
| 10. Zamanlayıcı | Ayrı onayla [günlük iş](BACKUP_AND_RECOVERY_GUIDE.md) etkin, ilk arşiv/geri yükleme/uyarı doğrulandı. | Son başarılı yedek ve uyarı teslimi görülmeden pilota başlamayın. |
| 11. Pilot | Sınırlı kullanıcı/işlem; ilk gerçek satışta stok, KDV, kasa, fiş ve rapor kontrolü. Test satışı canlıda oluşturulmaz. | Yeni işlemleri durdurun; uygulama sürümü ve veritabanı kurtarmasını ayrı değerlendirin. Finansal kaydı değiştirmek için ayrı onay alın. |

## İzole prova

`node scripts/test-procurement.mjs --reset-integration` boş mağazada sıfır aktivasyonu, eksik/yanlış bakiye reddini, eşzamanlı iki aktivasyonda tek aktivasyonu ve hatalı hesap planında PREPARING'in korunmasını sınar. Ayrı senaryoda LEGACY test mağazası doğrulanmış yedekle temizlenir; cari devir aynı Server Action'dan girilip fark fişiyle düzeltilir. Açılış stoku ve nakit/banka/cari mutabakatı sonrası ilk 12,50 TL satışın 10,42 TL hasılat, 2,08 TL KDV ve 6 TL stok maliyeti fişi doğrulanır.
