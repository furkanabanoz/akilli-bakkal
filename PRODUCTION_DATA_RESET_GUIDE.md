# Akıllı Bakkal — Production Data Reset

Mevcut ticari veri geliştirme/test fikstürüdür. Bu araç bir mağazanın test işlemlerini temizler; normal uygulamada reset ekranı veya API'si yoktur. Bu geliştirme sırasında **canlı reset çalıştırılmadı**.

## Prova ve onay

1. Önce `node scripts/test-procurement.mjs --reset-integration` ile atılabilir PostgreSQL üzerinde işlemi doğrulayın. Bu koşu gerçek uygulama işlemlerinden oluşan bir mağazayı resetler; canlı bağlantıyı kullanmaz.
2. Üretim işlemi için açık onay ve bakım penceresi gerekir. Cihazlarda işlemi durdurun ve bekleyen **gerçek** satış olmadığını doğrulayın. Operatör, özel yedek dizini, taşınabilir anahtar, PostgreSQL araçları ve ayrı geri yükleme alanına sahip olmalı. Gereken bağlantı yetkisi eksik veya RLS yalnızca kısmi bir görünüm veriyorsa komut hata verir.
3. Yönetim ortamına **ayrı** `RESET_DATABASE_URL` tanımlayın. Komut uygulamanın `DATABASE_URL` ya da `DIRECT_URL` değerine geri düşmez. Bağlantıyı/sırları komut satırına veya loga koymayın.
4. Sayıları ve mağaza kimliğini inceleyin:

   `node --import tsx scripts/production-data-reset.ts --store=<mağaza-id> --dry-run`

   Dry-run salt okunur transaction açar, silinecek tabloların sayılarını verir ve hedef veritabanı/mağaza/sayılar için bir onay değeri üretir. Hedef dışı bir kayıt hedef veriye referans veriyorsa işlemi durdurur.
5. **Yalnızca onaylı canlı işlemde**, yönetim ortamında `AKILLI_BAKKAL_ALLOW_PRODUCTION_RESET=YES` etkinleştirildikten sonra:

   `node --import tsx scripts/production-data-reset.ts --store=<mağaza-id> --apply --confirm=<dry-run-değeri>`

   Bakım penceresi sonunda canlı reset yetki anahtarını ortamdan kaldırın.

## İşlem ne yapar?

- PostgreSQL'de yazmaları geçici olarak kilitler, kapsamı/sayıları tekrar kontrol eder. Şifreli arşiv oluşturur ve ayrı loopback PostgreSQL kümesine **public şemayı** geri yükleyerek doğrular. Bu adım başarılı olmadan ilk DELETE çalışmaz. Yedek bütün veritabanını içerdiği için diğer mağazaları da kapsayan özel bir arşivdir.
- Ürün bazlı veresiye tahsilat satırları, tahsilat başlıkları ve ürün borç satırları da ilgili müşteri defterinden sonra, satış satırlarından önce temizlenir. Mağaza kapsamı dışındaki referanslar işlemi engeller.
- İlişkili hareketleri ve belgeleri bağımlılık sırasıyla temizler. Hedef satış, alış, sevkiyat, müşteri/tedarikçi, ürün, kategori, stok, kasa, muhasebe fişi ve satırı, gider kaydı, kampanya ve çevrimdışı alındılar temizlenir. İlişkisel kapsam dışı kayıt bulunduğunda yeniden sınıflandırma veya zincirleme silme yapmaz.
- Mağazayı, kullanıcıları ve hesap planını; gider kategorilerini, plan ve bütçe ayarlarını, kayıtlı cihazları, şemayı ve denetim geçmişini korur. Hedef mağazadaki hesapların oturum sürümünü artırarak yeniden giriş gerektirir. Eski offline kimlik bilgileri ve kasa oturumları kaldırıldığı için yeni oturumda bile eski kuyruk sunucuya aktarılamaz. Tarayıcıdaki yerel kuyruk fiziksel olarak silinmez; bakım sırasında cihazlar ayrı ayrı doğrulanır.
- Tüm hedef ticari ve finansal kayıtları tekrar sayar; silme sayısı değişirse veya artık kayıt varsa commit etmez. SQL hatasında bağlantı kapanırken transaction geri alınır. Diğer mağazaların satırları testte değişmedi. SKT/PARTİ/FEFO tabloları değiştirilmez; kapsamdaki ürüne bunlardan bir referans varsa komut durur.

## Son kabul ve geri dönüş

Komutun başarı JSON'undaki sıfır kalan sayıları ve doğrulanmış yedek kimliğini saklayın. Sahibin yeniden girişini, boş kataloğu/kasayı, sıfır mizana sahip hesap planını ve eski cihaz kuyruklarının reddini kontrol edin. Reset muhasebe durumunu etkinleştirmez. Mağaza eski muhasebe modundaysa, gerçek satıştan önce mevcut muhasebe hazırlık ve aktivasyon akışını tamamlayın. Ardından onaylı açılış bakiyesi ve gerçek ürünleri girin. Sorun çıkarsa tekrar reset çalıştırmayın; [kurtarma rehberindeki](BACKUP_AND_RECOVERY_GUIDE.md) ayrı hedef ve onaylı geri yükleme prosedürünü kullanın. Tüm veritabanını canlıya geri döndürmek, başka mağazaların resetten sonra eklediği kayıtları etkileyebilir.
