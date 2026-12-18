# Gerçek veritabanı — migration onay incelemesi

## Güncel durum

Uygulamanın DATABASE_URL ve Prisma CLI'ın DIRECT_URL bağlantıları salt okunur sorgularla kontrol edildi. Her ikisinde de 29 uygulanmış migration, geçerli geçmiş ve aynı iki mevcut bekleyen migration bulundu. Uygulanmış dosyalarda checksum uyuşmazlığı, yerelde bulunmayan geçmiş kaydı veya çözümlenmemiş başarısız migration yok. Yeni baseline veya migrate resolve gerekmiyor.

Canlı public şemasında 35 tablo var. Önceki PosDevice, PosDeviceStaff, OfflineCredential ve OfflineReceipt tabloları artık mevcut. PosFavoriteSet yok. Store.privacyPasswordHash mevcut, nullable TEXT ve default değeri yok. Prisma şema farkı yalnızca PosFavoriteSet ve foreign key'ini öneriyor; silme veya mevcut kolon dönüşümü önermiyor.

Ancak Prisma şemasında temsil edilmeyen özel indeksler ayrıca denetlendi: geçmiş SQL'lerde beklenen 92 indeks arasında CashSession_one_open_per_store eksik. Diğer beklenen indeksler mevcut ve geçerli; doğrulanmamış constraint bulunmadı. Aynı mağazada birden fazla açık kasa oturumu olan mağaza sayısı sorgu anında 0. Bu fiziksel eksiklik geçmiş kaydı değiştirilerek gizlenmemelidir.

## Onaya sunulan kapsam

1. [20261218010000_preserve_store_privacy_hash](prisma/migrations/20261218010000_preserve_store_privacy_hash/migration.sql): mevcut nullable TEXT tanımını doğrular. Alan zaten uygun olduğundan mevcut veriye dokunmaz; migration geçmişine tamamlanmış kayıt eklenir. Uyumsuz tanımda hata verir.
2. [20261218020000_add_pos_favorites](prisma/migrations/20261218020000_add_pos_favorites/migration.sql): yalnızca yeni PosFavoriteSet tablosunu oluşturur. Store kimliği primary key, sıralı productIds TEXT dizisi ve updatedAt alanı; Store foreign key'i ON DELETE RESTRICT kullanır. Favori satırları başlangıçta boş olacaktır.
3. [20261218030000_restore_open_cash_session_index](prisma/migrations/20261218030000_restore_open_cash_session_index/migration.sql): bu denetimde hazırlanan ek onarım. CashSession(storeId) üzerinde closedAt IS NULL koşullu unique indeksi geri getirir. İndeks zaten varsa tanımını doğrular. Hiçbir kasa oturumunu kapatmaz/silmez; mevcut veya yarışta oluşmuş çift açık oturum varsa oluşturma başarısız olmalıdır.

Mevcut migration dosyaları değiştirilmedi. Yeni onarım, uygulanmış eski migration'ı tekrar çalıştırmak veya geçmişini yeniden yazmak yerine ayrı migration olarak hazırlandı.

Bu SQL'lerde DROP, TRUNCATE, DELETE veya mevcut iş satırlarını değiştiren UPDATE yoktur. Normal Prisma deploy yalnızca ek olarak _prisma_migrations metadata'sını yazar. DDL/indeks oluşturma kısa süreli kilit ve IO oluşturabilir; sıfır operasyonel risk iddia edilmez. İş verisini silerek veya değiştirerek hata düzeltme yapılmayacaktır.

## Güncel yedek

- Konum: `backups/migration-review-TH7uUn/`.
- Zaman: 2026-12-17T23:16:28.751Z.
- Dosyalar: `database.dump.aes`, `key.dpapi`, `manifest.json`.
- Kapsam: pg_dump custom-format tüm veritabanı şema/verileri; public dahil arşiv katalogları doğrulandı. PostgreSQL sunucu rolleri, geri yükleme ownership/ACL ayarları ve harici Storage dosyaları kapsamında değildir.
- AES-256-GCM; anahtar Windows DPAPI CurrentUser ile korunur. Şifreli dosya ve saklanan anahtar yeniden açıldı; SHA-256 ve arşiv listesi doğrulandı. Açık veri diske yazılmadan yedeklendi.
- Yedek klasörünün Git'e eklenmemesi için yalnızca ilgili backup desenini dışlayan .gitignore satırı eklendi.
- DPAPI anahtarı mevcut Windows kullanıcı profiline bağlıdır; bu paket platformdan bağımsız/offsite felaket kurtarma çözümü olarak sunulmamaktadır.

## İzole doğrulama

Public şeması ve verileri, rastgele parolalı ve yalnızca 127.0.0.1'e bağlı geçici PostgreSQL kümesine geri yüklendi. Bulut sunucusuna özgü pg_attver kolon metadata'sı yalnızca yerel test SQL'inden çıkarıldı; özgün tam şifreli arşiv değiştirilmedi. Public dışındaki yönetilen Supabase şemalarının tam geri yüklemesi test edilmedi.

- Üç SQL dosyası izole kopyada başarılı.
- Önceden mevcut 35 tablonun satır sayısı ve sıralanmış JSON satırlarının SHA-256 değerleri önce/sonra aynı. Mevcut migration metadata satırları da bu karşılaştırmaya dahildir; yerel kontrol ham SQL uygulamasıdır.
- Kasa indeksi oluşturuldu; tekrar çalıştırmada mevcut doğru tanım kabul edildi.
- İzole kopyadaki mağaza/ürün kimlikleriyle favori satırı oluşturulup sırası ayrı bağlantıdan yeniden okunarak doğrulandı. Gerçek veritabanında favori/test satırı oluşturulmadı.
- Geçici açık verili kopya testten sonra durdurulup kaldırıldı; şifreli güncel yedek korundu.
- Prisma validate başarılı. Uygulama kodu değiştirilmedi; generate ve gerçek migration uygulaması onay sonrasına bırakıldı.

## Onay sonrasında

Bekleyen liste ve checksum'lar yeniden kontrol edilecek. Liste bu üç dosyadan farklıysa veya veri güvenliği koşulları değişmişse otomatik ilerlenmeyecek. Gerekirse yedek güncellenecek. Yalnızca onaylı pending migration'lar migrate deploy ile uygulanacak; reset, db push, force-reset veya körlemesine resolve kullanılmayacak.

Ardından Prisma Client generate, migration status ve şema/indeks doğrulamaları yapılacak. Üretimde favori tablosunun erişilebilirliği kontrol edilecek; gerçek satış veya finansal test kaydı oluşturulmayacak. Gerçek mağazanın favori listesini değiştiren kalıcılık testi ayrıca açıkça yetkilendirilmedikçe yapılmayacak; kalıcı yazma/okuma yolu bu aşamada izole kopyada doğrulanmıştır.

**Şu an gerçek veritabanına migration uygulanmadı. Üç migration için açık onay bekleniyor.**
