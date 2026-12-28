# Yedekleme ve felaket kurtarma

Mevcut [yedekleme mimarisi ve secret ayarları](docs/backup-recovery.md) geçerlidir. Otomatik Windows komutuna izole geri yükleme ve isteğe bağlı olay bildirimi eklendi.

```powershell
powershell.exe -NoProfile -File scripts/backup-windows.ps1 -Kind daily -RestoreAfterBackup -CheckMigrations -FailureEventSource AkilliBakkalBackup
```

1. Yetkili operatör özel yedek/açık olmayan ayna dizinlerini ve ayrı saklanan taşınabilir anahtarı hazırlar. Windows hesabı için dizin izinlerini sınırlar.
2. İşletim yöneticisi gerekiyorsa Application logunda `AkilliBakkalBackup` olay kaynağını önceden kaydeder; olay 4101 için mevcut izleme sisteminde alarm kurar. Komut hatada sıfır olmayan kod döndürür; kaynağın yazılamaması ayrıca bildirilir.
3. Görev Zamanlayıcı'ya günlük 02:15 görevi eklenir. Mutlak proje yolu, uygun hesap ve PostgreSQL araçları kullanılır. İlk çalışmada arşiv, yalıtılmış geri yükleme sonucu ve alarm yönlendirmesi doğrulanır.
4. Örnek saklama: 30 gün. Önce `BACKUP_RETENTION_DAYS=30` ile saklama aracını önizleyin; `--apply` işini yalnızca onaylı rotasyon için açın. Her türün son iki doğrulanabilen arşivi korunur; ayna rotasyonu ayrı yönetilir.
5. Tatbikat: `node scripts/test-procurement.mjs --backup-restore` yapay kaynak üzerinde günlük işi çalıştırır. Son koşuda 48 public tablo geri yüklendi ve 47 iş tablosunun satırlarının migration kontrolünde değişmediği doğrulandı. Geçersiz anahtarda sarmalayıcının başarısız olduğu ayrıca sınandı; üretim olay kaynağından alarm teslimi denenmedi.

Gerçek olayda canlıya doğrudan geri yüklemeyin: arşivi ve anahtarı ayrı makinede doğrulayın, yeni hedefte şema ve satır kontrollerini yapın, uygulama smoke testi ve duruş/geri dönüş onayı alın. Supabase yönetilen şemaları, harici dosyalar ve gönderilmemiş tarayıcı kuyrukları ayrı kurtarma kapsamıdır.

**Onay gerektiren canlı işler:** zamanlayıcı ve olay kaynağı kurulumu, alarm yönlendirme, silmeli rotasyon, gerçek yedek hedefi veya anahtar değişimi, canlıya geri yükleme. Bunlar bu turda kurulmadı veya tetiklenmedi.

## v1.0 Windows üretim kurulum ayrıntıları

- **Görev hesabı:** Ayrı hizmet hesabına yalnızca kaynak için gereken okuma, yedek/ayna/özel geçici dizin yazma ve ayrı yerel restore işleri için gerekli hakları verin. Ağ erişimi ve PostgreSQL araçları bu hesapla doğrulanmalı. Parolayı/anahtarı görev argümanlarında saklamayın. DPAPI yalnızca ilgili Windows kullanıcısı ve makinesiyle çalışır; bağımsız kurtarmada harici anahtar gereklidir.
- **Eylem:** Görev Zamanlayıcı'da program `powershell.exe`, çalışma dizini mutlak proje yolu, argümanlar `-NoProfile -File "C:/.../scripts/backup-windows.ps1" -Kind daily -RestoreAfterBackup -CheckMigrations -FailureEventSource AkilliBakkalBackup`. 02:15 yerel saati ve saat dilimini kaydedin. Görev zaten çalışıyorsa ikinci örneği başlatmayın; kaçan tetikleyiciyi sonra çalıştır seçeneğini değerlendirin. Görevi onaya kadar devre dışı bırakın.
- **Uyarı:** Yetkili yönetici Application logunda olay kaynağını hazırlar. İzleme hem 4101 olayını hem sıfır olmayan görev sonucunu ve beklenen günlük başarılı arşivin yokluğunu takip eder. Kurulumda ayrı yapay hedefte geçersiz anahtarla uyarı testi yapın; doğru anahtarı geri yükleyip ilk başarılı çalışma kaydını görün.
- **Rotasyon:** 30 gün önerisi, en az iki doğrulanmış yedek/tür politikasıyla birlikte uygulanır. Önce ayrı bir görevde önizle, sonucu incele, sonra yalnızca onayla silmeli rotasyonu etkinleştir. Üretim ayna hedefinin tarih/saklama ve yerel disk kaybı senaryosu ayrı doğrulanır.
- **Felaket tatbikatı:** Güncel arşivi ve harici anahtarı farklı makinede ayrı veritabanına doğrulayın. RLS ve yönetilen Supabase şemaları, dış dosyalar, cihaz kuyrukları, yeniden giriş ve ilk salt okunur raporlar ayrı kontrol edilir. Önceki sürüme dönmek veritabanı geri yüklemesi değildir.

**v1.0 prova sonucu:** `--backup-restore` geçici Windows/PostgreSQL testinde şifreli yedeği açtı, 48 public tabloyu geri yükledi ve 47 iş tablosunun migration sonrası değişmediğini doğruladı. 30 günlük saklama önizlemesi dosya silmedi; açık uygulama yalnızca eski adayı kaldırdı ve son iki doğrulanmış arşivi korudu. Üretim olay kaynağı, görev hesabı ve alarm teslimi denenmedi veya etkinleştirilmedi.

### Alarm teslim kabulü

1. Ayrı test görevi ve test arşiv dizininde, geçici bir yanlış anahtarla geri yüklemeyi başarısız bırakın. Üretim anahtarını veya üretim yedeğini değiştirmeyin.
2. Görev sonucu sıfır olmamalı; Application günlüğünde kaynak `AkilliBakkalBackup` ve olay `4101` görünmeli. Alarm alıcısı, olay saati ve takip numarasını kabul kaydına eklesin. Yalnızca Windows olayının oluşması teslim kanıtı değildir.
3. Doğru test anahtarıyla yeniden çalıştırın. Doğrulanmış yeni arşiv/geri yükleme kaydını görün; alarmı kapatın ve test görevini kaldırın. Kaçırılan günlük çalışmanın ayrıca alarm ürettiğini doğrulayın.

### 28 Aralık 2026 — otomatik prova ve veri bütünlüğü

`node scripts/test-procurement.mjs --backup-restore` artık PowerShell bağımlılığı olmayan portatif CLI yolunu kullanır. Kaynak ve izole geri yüklenen public uygulama tablolarının satır özetleri karşılaştırılır; Unicode ve saklama politikası doğrulanır. Gerçek zamanlanmış Windows görevi/DPAPI ayrı kabul kapısıdır. [Yayın kalite kapısı](docs/RELEASE_QUALITY_GATE.md) süreci ve kapsamı açıklar.
