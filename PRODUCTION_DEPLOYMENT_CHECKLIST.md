# Üretime geçiş kontrol listesi

**Durum: Açık engeller var; üretime geçiş onaylanmadı.**

Uygulanacak 11 adım, kabul ve hata halinde geri dönüşler: [v1.0 aktivasyon kılavuzu](PRODUCTION_ACTIVATION_GUIDE.md).

- [ ] Ayrı canlı migration onayı alınırsa [cari devir enum migration'ını](prisma/migrations/20261220000000_party_opening_balances/migration.sql) yazma kapalı ve doğrulanmış yedek mevcutken uygula. İlk devirden önce sürüm ile şema uyumluluğunu doğrula.
- [ ] İlk devirden sonra `OPENING` okuyamayan eski uygulama sürümüne doğrudan dönme veya enum değerini kaldırma. Yazmaları durdur; önce uyumlu uygulama sürümüyle dönmeyi değerlendir. Yedekten dönüş gerekirse kesit sonrasında yazılan işlemleri envanterle ve yetkili onayıyla önce izole restore doğrula.
- [ ] Ayrı onayla [dönem kilidi migration'ı](prisma/migrations/20261220010000_accounting_period_cutoff/migration.sql) uygulandıktan sonra dönem kapatmadan önce bekleyen POS kuyruklarını ve tarihli faturaları mutabık kıl. Uygulama geri alınsa bile kapalı günlere giriş engelini kaldırma; eski sürümün bu hatayı kullanıcıya nasıl bildirdiğini önceden kontrol et.

- [ ] Mevcut kayıtlar test verisidir; tarihsel farkları onarmak yerine [mağaza temizliğini](PRODUCTION_DATA_RESET_GUIDE.md) onayla ve doğrula. Ardından gerçek başlangıç verilerini ve açılış bakiyelerini gir.
- [ ] Yapılandırılmış mağaza salt okunur kontrolde `LEGACY` durumunda. Reset bu ayarı değiştirmez. Gerçek işleme başlamadan önce muhasebe hazırlığını, açılış değerlerini ve aktivasyonu yetkili kullanıcıyla doğrula.
- [ ] [Manuel kabul](MANUAL_ACCEPTANCE_CHECKLIST.md) ve açık [erişim denetimlerini](SECURITY_AUDIT_REPORT.md) tamamla.
- [ ] [Yedekleme](BACKUP_AND_RECOVERY_GUIDE.md) görevini onaylı hesapta kur; ilk alarm, arşiv ve bağımsız geri yüklemeyi gör.
- [ ] Hedef commit, üretim ortam değişkenleri, migration durumu, uygulama sağlığı ve geri dönüş sürümü kontrol edilsin. Schema değişikliği gerekiyorsa ayrı canlı migration onayı alınsın.
- [ ] Kullanıcı onayından sonra push/deployment. Üretimde test satışı oluşturmadan giriş, yetki ve salt okunur rapor smoke testi. Sapmada yönlendirmeyi önceki onaylı sürüme döndür.

## Akıllı Asistan V1 — onay bekleyen yayın hazırlığı

21 Aralık 2026 salt okunur kontrolü: canlı Supabase PostgreSQL 17.12'de 44 uygulanmış migration'ın checksum'ı yerel dosyalarla eşleşti; başarısız, geri alınmış veya bilinmeyen kayıt görülmedi. Bekleyen tek dosya [20261221000000_smart_assistant_preferences](prisma/migrations/20261221000000_smart_assistant_preferences/migration.sql). Yeni adlar canlıda boş, `Store.id` ve `User.id` geçerli `text` birincil anahtarlar, migration rolü gerekli oluşturma ve referans yetkilerine sahip.

Bekleyen SQL yalnızca iki yeni tablo, yeni tablolardaki kısıtlar, bir indeks ve RLS ekler. Mevcut muhasebe tablolarına yazmaz veya onları değiştirmez. Cascade yalnızca gelecekteki mağaza/kullanıcı silmelerinde asistan kayıtlarına uygulanır. İlgili canlı DDL tetikleyicileri RLS'yi açar veya PostgREST şema bildirimini gönderir. Salt okunur Prisma şema farkında ayrıca eski üç `Campaign` FK **adlandırma** farkı görülür; adlar tarihsel kampanya migration'ıyla uyumludur ve V1 dosyası bunları değiştirmez. Diff çıktısını çalıştırmayın. Veri kaybı veya mevcut muhasebe kayıtlarını değiştiren bir yol saptanmadı; canlı uygulama denenmedi. Yoğun yazma sırasında yeni FK'lerin oluşturulması kısa süreli kilit beklemesine yol açabilir.

**Aşağıdaki yazma ve gönderme komutları hazırlanmış, çalıştırılmamıştır.** Yayında mevcut ücretsiz altyapıyı kullanın. Doğru üretim hedefini, uzak dalın ilerlemediğini ve güncel, izole geri yüklemesi doğrulanmış şifreli yedeği kontrol edin. Onaydan sonra, düşük trafikte önce migration, sonra ayrı onayla push:

```powershell
# Salt okunur: bekleyen tek migration yukarıdaki dosya olmalı.
pnpm exec tsx scripts/verify-migration-history.ts
git ls-remote --heads origin akilli-bakkal-son-surum

# Yalnızca canlı migration onayı ve yedek doğrulamasından sonra.
pnpm exec prisma migrate deploy
# Sadece başarıdan sonra; bekleyen migration kalmamalı.
pnpm exec prisma migrate status
pnpm exec tsx scripts/verify-migration-history.ts

# Yalnızca ayrıca onaylanırsa: önce gönderim önizlemesi.
git push --dry-run origin HEAD:refs/heads/akilli-bakkal-son-surum
# Üretim otomatik deploy'u tetikleyebileceğinden deploy onayı da gerekir.
git push origin HEAD:refs/heads/akilli-bakkal-son-surum
```

Bir adım hata verirse sonraki adıma geçmeyin. Ayrı bir deploy komutu bu hazırlığın parçası değildir. Uygulama geri alınırsa yeni tabloları yerinde bırakın; otomatik `DROP`, reset veya canlı geri yükleme çalıştırmayın.
