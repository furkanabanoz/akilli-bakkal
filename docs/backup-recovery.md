# Şifreli PostgreSQL yedekleme ve kurtarma

## Kapsam

`scripts/backup-database.ts` aynı manuel giriş noktasıdır. Artık düz dump üretmez: PostgreSQL custom archive akışını bellekte AES-256-GCM ile şifreler. Şifreli dosya SHA-256, düz arşiv SHA-256 ve `pg_restore` ile tam SQL çözümleme kontrolünden geçmeden başarılı metadata yazılmaz. SQL yalnızca akışta kontrol edilir, diske/loga yazılmaz ve bir veritabanına uygulanmaz. Dosyalar `.partial` üzerinden tamamlanır; ortak dizindeki `.running` kilidi eşzamanlı işi engeller. Çökme sonrası kalan kilit, çalışan iş olmadığı doğrulanarak elle kaldırılmalıdır; otomatik kilit çalma yoktur.

Yedekler satış/kasa/muhasebe kayıtlarına yazmaz. Roller, sahiplik/ACL ve Supabase Storage içindeki fiziksel dosyalar dahil değildir. Tarayıcıda henüz senkronize edilmemiş satışlar PostgreSQL yedeğinde yoktur. Yedekleme Supabase ücretli planına veya ücretli hizmete bağlı değildir.

## Yapılandırma

- `DIRECT_URL`: mevcut doğrudan PostgreSQL bağlantısı. Komut argümanlarına veya loga yazılmaz.
- `BACKUP_DIRECTORY`: herkese açık olmayan, erişimi işletim sistemi izinleriyle sınırlandırılmış dizin. Varsayılan `backups/encrypted`. Yeni kurulumlarda kaynak ve dağıtım klasörü dışında mutlak bir yol kullanın. Mevcut yapılandırılmış yollar ve yerel varsayılan otomatik olarak taşınmaz.
- `POSTGRES_BIN_DIRECTORY`: uyumlu `pg_dump`, `pg_restore`, izole test için `initdb`, `pg_ctl`, `psql` dizini. PostgreSQL istemcisi sunucu sürümünden eski olmamalıdır.
- `BACKUP_ENCRYPTION_KEY`: bağımsız, kriptografik rastgele 32 baytın Base64 değeri. Anahtarı parola yöneticisi/güvenli secret deposunda ayrı tutun; Git'e veya loga koymayın. Kaybolursa yedek açılamaz. Anahtarı değiştirmeden önce eski yedekleri açmak için eski anahtarı koruyun.
- `BACKUP_MIRROR_DIRECTORY`: isteğe bağlı ayrı, özel ve erişilebilir konum. Şifreli kopya SHA-256 ile kontrol edilir. Aynı disk üzerindeki ikinci klasör disk arızasına karşı koruma sağlamaz.
- `BACKUP_RETENTION_DAYS`: en az 7; tanımlanmadıkça silme yapılmaz. Saklama komutu önce önizlemedir, yalnızca `--apply` ile bu yeni biçimdeki eski arşivler silinir. Her türün son iki doğrulanabilen arşivi tutulur. Eski migration yedeklerine dokunulmaz. Ayna konum otomatik budanmaz.

Manuel: `npx tsx scripts/backup-database.ts manual`.

Windows kolaylığı: `powershell -NoProfile -File scripts/backup-windows.ps1 -Kind manual`. Harici anahtar yoksa yalnızca mevcut Windows hesabının açabileceği DPAPI anahtarı oluşturur. **Bu tek başına taşınabilir felaket kurtarma değildir**: işletim sistemi/hesap kaybına karşı bağımsız güvenli harici anahtar seçeneğini kullanın. Windows zamanlayıcısı aynı hesapla çalışmalıdır; dosya/klasör ACL'leri yönetici tarafından sınırlandırılmalıdır.

## Gerçek otomatik çalışma

Zamanlayıcının kurulması, makinenin açık olması, ağ/secret/araç erişimi ve ilk gerçek çalışmanın doğrulanması gerekir. Bu şartlar sağlanmadan otomatik yedekleme etkin kabul edilmez. Aynı anda tetiklenirse kilit nedeniyle biri başarısız olur; farklı saatler seçin.

Mevcut sunucu/CI için örnek cron (çalışma dizini ve secret ortamını kurulumunuza göre ayarlayın):

```cron
15 2 * * * cd /absolute/project && ./node_modules/.bin/tsx scripts/backup-database.ts daily
45 2 * * 0 cd /absolute/project && ./node_modules/.bin/tsx scripts/backup-database.ts weekly
15 3 1 * * cd /absolute/project && ./node_modules/.bin/tsx scripts/backup-database.ts monthly
```

Windows Task Scheduler: günlük 02:15, haftalık Pazar 02:45, aylık ayın 1'i 03:15 için ayrı görevler; eylem `powershell.exe -NoProfile -WindowStyle Hidden -File "C:/.../scripts/backup-windows.ps1" -Kind daily` (diğer görevlerde weekly/monthly). Bu belge görevleri kurmaz. Uyuyan/kapalı bilgisayarda planlanan saatte çalışması garanti değildir. Kendi sunucunuzda OWNER ekranının durumu gösterebilmesi için bölümün aynı özel yedek dizinine okuma erişimi gerekir. [Vercel işlevlerinin dosya sistemi](https://vercel.com/docs/functions/runtimes#file-system-support) operatör dizinini görmez ve kalıcı yedek deposu olarak kullanılmaz; Vercel üzerindeki OWNER ekranı yerel durumun oradan doğrulanamayacağını belirtir. Yedek işleri uygulama dağıtımından ayrı çalıştırılır.

Dağıtım için yalnızca temiz bir checkout kullanın. Yerel yedekler, dökümler ve anahtar dosyaları uygulama ile yüklenmemelidir. Next.js dosya izleme ve [Vercel yükleme kuralları](https://vercel.com/docs/deployments/vercel-ignore) bilinen varsayılan yolları ve yedek dosya türlerini hariç tutar; yeni bir dosya adı veya konum eklenirse bu sınırı koruyun. Normal `pnpm build` sonunda yayın denetimi otomatik çalışır. `next build` doğrudan çalıştırılmışsa, yayımlamadan önce `node scripts/check-backup-traces.mjs` komutunu çalıştırın. Denetim Next.js izlerini ve `public`, `.next/static`, `.next/standalone`, `.vercel/output` dizinlerinden mevcut olanları özel dosya adları açısından kontrol eder; yedek veya secret içeriğini okumaz. Standalone tarafından kopyalanabilen `.env` dosyalarını dağıtım artefaktından çıkarın ve değerlerini çalışma zamanı ortamında sağlayın.

## İzole geri yükleme

`npx tsx scripts/verify-backup-restore.ts <backup-id>` veya Windows sarmalayıcısında `-Action Verify -BackupId <id>`.

Önce tüm arşiv kimliği/şifreleme/SHA-256 doğrulanır. Araç kendi geçici SCRAM parolalı, yalnızca `127.0.0.1` dinleyen PostgreSQL kümesini oluşturur; hedef URL kabul etmez. Yalnızca `public` şeması bu izole kümeye yüklenir. Yönetilen bulutun standart PostgreSQL'in tanımadığı `pg_attver` kolon metadata satırları yalnızca test akışından çıkarılır; asıl yedek değişmez. Tablo oluşumu doğrulanır, küme durdurulur ve yalnızca aracın kendi geçici dizini temizlenir. Supabase auth/storage/realtime gibi yönetilen şemaların tam felaket kurtarması bu testle doğrulanmış sayılmaz.

OWNER ekranı: `/accounting/backups`. Arşiv kontrolü ile izole public geri yükleme zamanı ayrı gösterilir. Canlıya geri yükleme düğmesi veya API'si yoktur. Gerçek geri yükleme için hedef planı, güncel yedek, duruş planı ve açık kullanıcı onayı gerekir.
