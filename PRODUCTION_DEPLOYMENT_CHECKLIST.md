# Üretime geçiş kontrol listesi

**Durum: Açık engeller var; üretime geçiş onaylanmadı.**

Uygulanacak 11 adım, kabul ve hata halinde geri dönüşler: [v1.0 aktivasyon kılavuzu](PRODUCTION_ACTIVATION_GUIDE.md).

- [ ] Mevcut kayıtlar test verisidir; tarihsel farkları onarmak yerine [mağaza temizliğini](PRODUCTION_DATA_RESET_GUIDE.md) onayla ve doğrula. Ardından gerçek başlangıç verilerini ve açılış bakiyelerini gir.
- [ ] Yapılandırılmış mağaza salt okunur kontrolde `LEGACY` durumunda. Reset bu ayarı değiştirmez. Gerçek işleme başlamadan önce muhasebe hazırlığını, açılış değerlerini ve aktivasyonu yetkili kullanıcıyla doğrula.
- [ ] [Manuel kabul](MANUAL_ACCEPTANCE_CHECKLIST.md) ve açık [erişim denetimlerini](SECURITY_AUDIT_REPORT.md) tamamla.
- [ ] [Yedekleme](BACKUP_AND_RECOVERY_GUIDE.md) görevini onaylı hesapta kur; ilk alarm, arşiv ve bağımsız geri yüklemeyi gör.
- [ ] Hedef commit, üretim ortam değişkenleri, migration durumu, uygulama sağlığı ve geri dönüş sürümü kontrol edilsin. Schema değişikliği gerekiyorsa ayrı canlı migration onayı alınsın.
- [ ] Kullanıcı onayından sonra push/deployment. Üretimde test satışı oluşturmadan giriş, yetki ve salt okunur rapor smoke testi. Sapmada yönlendirmeyi önceki onaylı sürüme döndür.
