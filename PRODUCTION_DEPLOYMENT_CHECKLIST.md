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
