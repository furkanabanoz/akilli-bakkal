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
