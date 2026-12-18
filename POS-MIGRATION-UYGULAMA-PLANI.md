# POS migration güvenli uygulama planı

## Son doğrulama ve yedek

### İzole geri yükleme ve migration replay sonuçları

- Şifreli arşiv DPAPI anahtarıyla açılıp bağımsız yerel PostgreSQL kümesine geri yüklendi. Bulut sunucusuna özgü `ALTER COLUMN ... SET (pg_attver=...)` satırları yalnızca yerel geri yükleme için çıkarıldı; özgün arşiv değiştirilmedi. İlk doğrudan restore bu desteklenmeyen metadata yüzünden başarısız oldu; uyumlu SQL aktarımıyla geri yükleme başarılı oldu.
- İleri POS SQL'i gerçek verinin bu yerel kopyasında uygulandı. Öncesi/sonrası satır sayıları ve sıralanmış JSON satırlarının SHA-256 değerleri karşılaştırıldı: mevcut 30 tablonun tamamı değişmeden kaldı. Bu sonuç mevcut yedek anlık görüntüsü içindir; canlı eşzamanlı trafik garantisi değildir.
- İlk 27 migration boş ayrı yerel veritabanında sırasıyla başarıyla çalıştırıldı. Kolonlar, indeksler, FK/PK/check constraint tanımları ve enum değerleri canlı şemayla karşılaştırıldı.
- **Ek eksik finansal güvenlik indeksi bulundu:** `CashSession_one_open_per_store`. Canlıda birden fazla açık kasa oturumu olan mağaza sayısı sorgu anında 0. İndeks ileri SQL'e eklendi ve yerel veri kopyasında başarıyla oluşturuldu. Canlıya uygulanırken yarışta oluşabilecek bir çakışma indeks oluşturmayı başarısız kılmalıdır; otomatik kasa kapatma veya satır silme yapılmamalıdır.
- `ProductUnit` ve `CashMovementType` enum etiket kümeleri eşit, PostgreSQL sıralamaları farklı. `NOT NULL` katalog constraint kayıtları PostgreSQL sürümleri arasında farklı temsile sahip; kolon nullable durumları karşılaştırmada eşit. Canlıda ek `Store.privacyPasswordHash` alanı var. Bu farklar kayda alınmadan ilk 27 migration körlemesine uygulanmış işaretlenmemelidir. Enum tipleri yeniden oluşturulmamalıdır.
- Üretim onay kapsamı: mevcut privacy alanı ve enum sıralamaları korunarak doğrulanmış baseline stratejisinin tamamlanması; dört POS tablosu ve eksik kasa unique indeksinin eklenmesi. Şema/metadata yazımı için açık üretim onayı alınmadan ilerlenmez. Onay, mevcut finansal satırları değiştirme/silme yetkisi değildir.

- Canlı → Prisma farkı salt okunur `migrate diff` ile alındı. Dört eksik tabloya ek olarak canlı `Store.privacyPasswordHash` nullable TEXT sütununun Prisma şemasında bulunmadığı görüldü. Bu alanın kaldırılması önerisi reddedildi; alan ve içeriği korunmalıdır.
- [Eklemeli ileri SQL](POS-CANLI-SEMA-FARKI.sql) hazırlandı: dört tablo, gerekli indeks ve foreign key'ler; transaction ve kısa lock timeout içerir. Mevcut privacy alanını silmez. Bu dosya alternatif inceleme SQL'idir; orijinal iki migration ile birlikte çalıştırılmamalıdır. Baseline veya uygulanmış migration değildir.
- Public şeması ve verileri için custom-format pg_dump alındı; arşiv düz metin olarak diske yazılmadan AES-256-GCM ile şifrelendi. Anahtar Windows DPAPI CurrentUser ile korundu. Yedek klasörü: `C:/Users/Furkan/AppData/Local/Temp/vscode-agent-codex-sandbox-fuZp5l/akilli-production-backup-8saZD5`. Temp konumu kalıcı arşiv değildir; onaylı uygulamadan önce kontrollü kalıcı yedek konumuna taşınmalıdır.
- Arşivin şifre çözümü/orijinal içerikle eşitliği ve PGDMP başlığı doğrulandı. Yukarıdaki yerel uyumluluk sınırlamasıyla geri yükleme kontrolü de tamamlandı. Bu public yedek tam Supabase sistem yedeği değildir: auth/storage, tarayıcı IndexedDB ve sunucu rolleri kapsam dışıdır. DPAPI anahtarı aynı Windows kullanıcı profiliyle açılabilir.
- `_prisma_migrations` hâlâ yok. Geçmiş yazılmadı; üretimde hiçbir DDL/DML uygulanmadı. `prisma validate` başarılı. Uygulama kodu değiştirilmedi.
- Bir sonraki üretim adımı için açık onay gerekir: önce izole geri yükleme ve migration replay ile kayıpsız baseline doğrulaması; ardından ayrı onaylı üretim uygulaması. Privacy alanını ve mevcut 30 tabloyu korumadan otomatik baseline/resolve yapılmamalıdır.

## Karar: Şu anda uygulama yapılmamalı

Salt okunur kontrollerde hem uygulamanın `DATABASE_URL` hem Prisma CLI'ın `DIRECT_URL` bağlantısında:

- `public.PosDevice`, `PosDeviceStaff`, `OfflineCredential`, `OfflineReceipt` yok.
- `Store`, `User`, `Sale`, `JournalEntry` mevcut; public şemasında 30 tablo var.
- Görünen kullanıcı şemalarının hiçbirinde `_prisma_migrations` tablosu bulunamadı.
- Yerelde 29 migration klasörü var. `DIRECT_URL` üzerinde ilk migration'ın oluşturacağı dört isimli indeks (`User_storeId_id_key` dahil) mevcut değil.

Dolayısıyla hangi migration'ların uygulanmış olduğunu, checksum uyumunu ve başarısız migration kayıtlarını doğrulamak mümkün değil. Bu durum tüm migration'ların beklediği veya hiçbirinin uygulanmadığı anlamına gelmez. İki bağlantının host'ları farklı, veritabanı adları aynı; iki bağlantıda da yukarıdaki durum görüldü. Aynı fiziksel veritabanına işaret ettikleri yalnızca bu bilgilerle kesinleştirilmiş değildir.

Bu nedenle doğrudan `migrate deploy` veya geçmişi düzeltmek için `migrate resolve` çalıştırılmamalıdır. Otomatik baseline, reset, db push veya veri değişikliği yapılmadı.

## Hazır SQL — yeni migration gerekmiyor

Mevcut şemanın dört modelindeki sütunlar, anahtarlar, indeksler ve foreign key'ler aşağıdaki iki migration'ın sıralı toplamında tanımlıdır. UUID varsayılanları Prisma tarafından üretilir; SQL'de veritabanı UUID default'u olmaması tek başına eksiklik değildir.

1. [20261216230000_add_pos_device_registry/migration.sql](prisma/migrations/20261216230000_add_pos_device_registry/migration.sql)
   - `PosDevice` oluşturur.
   - `PosDeviceStaff` oluşturur.
   - Cihaz/personel indekslerini ve mağaza kapsamlı foreign key'leri oluşturur.
   - Mevcut `User` tablosunda `User_storeId_id_key` unique indeksini oluşturur.
2. [20261217010000_add_personal_offline_authorization/migration.sql](prisma/migrations/20261217010000_add_personal_offline_authorization/migration.sql)
   - `PosDevice.bindingKey` nullable sütununu ekler.
   - `OfflineCredential` oluşturur.
   - `OfflineReceipt` oluşturur.
   - Credential/receipt indekslerini ve kullanıcı/cihaz/mağaza foreign key'lerini oluşturur.

Uygulanması değerlendirilecek SQL bu dosyaların mevcut içeriğidir. Dosyalar değiştirilmedi; aynı tabloları tekrar oluşturan üçüncü migration veya geçmişi gizleyen `IF NOT EXISTS` eklenmedi.

## Mevcut verilere etkisi

- İki SQL dosyasında `DROP`, `TRUNCATE`, `DELETE` veya iş verisine yönelik `UPDATE` yoktur.
- Yeni tablolar boş oluşturulur. Mevcut satış, muhasebe, bakiye ve stok satırları dönüştürülmez veya silinmez.
- Tarayıcı IndexedDB ve offline kuyruk kayıtlarına dokunmaz.
- Mevcut `User` tablosuna unique indeks eklenmesi kilit/IO oluşturabilir. Var olan aynı isimli indeks, gerekli üst tablo/kolonların eksikliği veya constraint uyuşmazlığı uygulamayı başarısız kılabilir. İlgili SQL yeniden çalıştırılabilir/idempotent değildir.
- Yeni foreign key'ler `ON DELETE RESTRICT` kullanır; gelecekte ilişkili kullanıcı/mağaza/cihaz silmelerini engelleyebilir. `ON UPDATE CASCADE` ilişkili anahtar güncellemelerine uygulanır.

## Onaydan önce gerekli adımlar

1. Hedef uygulama/direct bağlantılarının doğru ortam ve aynı amaçlanan veritabanına gittiğini doğrula; sırları rapora veya konsola yazma.
2. Şifreli tam veritabanı yedeği al; izole kopyaya geri yüklenebilirliğini doğrula.
3. Mevcut veritabanının DDL'ini migration geçmişiyle salt okunur karşılaştır. Eski kayıt/backup/deploy belgelerinden eksik migration geçmişinin nedenini belirle. Mevcut tablo varlığı tek başına uygulanmış migration kanıtı değildir.
4. Gerçek şemaya uyan baseline/metadata geri yükleme planını ayrıca hazırla ve onaya sun. `_prisma_migrations` kayıtlarını tahminen oluşturma veya eski migration'ları topluca uygulanmış sayma.
5. Hedefte mevcut indeks/constraint isimlerini, `User(storeId,id)` ve `Store(id)` anahtarlarını doğrula. Yukarıdaki iki migration'ın değişmeden uygulanabilirliğini geri yüklenmiş izole kopyada kontrol et.
6. Geçmiş uyuşmazlığı giderilmiş ve yalnızca beklenen migration'lar kalmışsa uygulama penceresi, kilit süresi ve geri dönüş planıyla açık uygulama onayı al. `migrate deploy` tüm bekleyen migration'ları çalıştırabileceğinden yalnızca bu iki dosyanın uygulanacağını varsayma.
7. Onaylı uygulamadan sonra dört tablo, bindingKey, indeksler ve foreign key'leri doğrula; migration durumunu tekrar kontrol et. Gerekirse uygulamayı yeniden başlat. Mevcut verileri silerek geri dönme; sorun halinde yeni offline yazımları durdur ve ayrı kurtarma planı uygula.

## Bu aşamada yapılanlar

Mevcut SQL/şema incelemesi ve iki bağlantıda salt okunur katalog sorguları. Migration, veri yazımı, client generate veya test paketi çalıştırılmadı. Uygulama engeli: doğrulanabilir migration geçmişinin bulunmaması.
