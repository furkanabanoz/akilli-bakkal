# Akıllı Bakkal — Production Data Reset

Bu araç katalog dahil tüm ticari kayıtları silen **yalnızca atılabilir test veritabanı** aracıdır. Kalıcı/canlı veritabanında `--apply` yasaktır; normal uygulamada reset ekranı veya API'si yoktur. Canlı reset çalıştırılmadı. Katalog, barkod ve carileri koruyan işlem reseti ayrı bir araç olarak tasarlanmalı ve doğrulanmalıdır.

## Prova ve onay

1. Önce `node scripts/test-procurement.mjs --reset-integration` ile atılabilir PostgreSQL üzerinde işlemi doğrulayın. Bu koşu gerçek uygulama işlemlerinden oluşan bir mağazayı resetler; canlı bağlantıyı kullanmaz.
2. Test harness rastgele port, veritabanı ve geçici PostgreSQL veri dizini oluşturur; gerçek sunucu kimliğini doğrular. `--apply` ayrıca aynı harness kimliğini ve bağlı örneğin veritabanı/adres/port/veri dizinini kontrol eder. Eski `AKILLI_BAKKAL_ALLOW_PRODUCTION_RESET` değişkeni artık yetki vermez.
3. Ayrı `RESET_DATABASE_URL` ile gerekirse yalnızca salt okunur plan çalıştırılabilir:

   `node --import tsx scripts/production-data-reset.ts --store=<mağaza-id> --dry-run`

   Bu araç katalog silinmesini de planlar; sonuç canlı işlem yetkisi değildir. Bağlantıyı/sırları komut satırına veya loga koymayın. Hedef dışı referans varsa durur.
4. **Canlıda uygulamayın.** Katalog koruyan yeni işlem reseti hazır olup atılabilir ortamda geri yükleme ve muhasebe/mağaza izolasyonu kontrollerini geçene kadar canlı temizleme yapılmaz.

## Atılabilir test sıfırlaması ne yapar?

- PostgreSQL'de yazmaları geçici olarak kilitler, kapsamı/sayıları tekrar kontrol eder. Şifreli arşiv oluşturur ve ayrı loopback PostgreSQL kümesine **public şemayı** geri yükleyerek doğrular. Bu adım başarılı olmadan ilk DELETE çalışmaz. Yedek bütün veritabanını içerdiği için diğer mağazaları da kapsayan özel bir arşivdir.
- Ürün bazlı veresiye tahsilat satırları, tahsilat başlıkları ve ürün borç satırları da ilgili müşteri defterinden sonra, satış satırlarından önce temizlenir. Mağaza kapsamı dışındaki referanslar işlemi engeller.
- İlişkili hareketleri ve belgeleri bağımlılık sırasıyla temizler. Hedef satış, alış, sevkiyat, müşteri/tedarikçi, ürün, kategori, stok, kasa, muhasebe fişi ve satırı, gider kaydı, kampanya ve çevrimdışı alındılar temizlenir. İlişkisel kapsam dışı kayıt bulunduğunda yeniden sınıflandırma veya zincirleme silme yapmaz.
- Mağazayı, kullanıcıları ve hesap planını; gider kategorilerini, plan ve bütçe ayarlarını, kayıtlı cihazları, şemayı ve denetim geçmişini korur. Hedef mağazadaki hesapların oturum sürümünü artırarak yeniden giriş gerektirir. Eski offline kimlik bilgileri ve kasa oturumları kaldırıldığı için yeni oturumda bile eski kuyruk sunucuya aktarılamaz. Tarayıcıdaki yerel kuyruk fiziksel olarak silinmez; bakım sırasında cihazlar ayrı ayrı doğrulanır.
- Tüm hedef ticari ve finansal kayıtları tekrar sayar; silme sayısı değişirse veya artık kayıt varsa commit etmez. SQL hatasında bağlantı kapanırken transaction geri alınır. Diğer mağazaların satırları testte değişmedi. SKT/PARTİ/FEFO tabloları değiştirilmez; kapsamdaki ürüne bunlardan bir referans varsa komut durur.

## Test sonrası kabul ve geri dönüş

Komutun başarı JSON'undaki sıfır kalan sayıları ve doğrulanmış yedek kimliğini saklayın. Sahibin yeniden girişini, boş kataloğu/kasayı, sıfır mizana sahip hesap planını ve eski cihaz kuyruklarının reddini kontrol edin. Reset muhasebe durumunu etkinleştirmez. Mağaza eski muhasebe modundaysa, gerçek satıştan önce mevcut muhasebe hazırlık ve aktivasyon akışını tamamlayın. Ardından onaylı açılış bakiyesi ve gerçek ürünleri girin. Sorun çıkarsa tekrar reset çalıştırmayın; [kurtarma rehberindeki](BACKUP_AND_RECOVERY_GUIDE.md) ayrı hedef ve onaylı geri yükleme prosedürünü kullanın. Tüm veritabanını canlıya geri döndürmek, başka mağazaların resetten sonra eklediği kayıtları etkileyebilir.
