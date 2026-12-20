# Üretime geçiş kontrol listesi

**Durum: Açık engeller var; üretime geçiş onaylanmadı.**

- [ ] [Finansal bulguları](FINAL_PRODUCTION_READINESS_REPORT.md) dönem ve kaynak belgelerle doğrula. Geçmiş belgeyi körlemesine fişleme; mahsup/açılış veya ters kayıt yaklaşımını sorumlu kişi onaylasın.
- [ ] [Manuel kabul](MANUAL_ACCEPTANCE_CHECKLIST.md) ve açık [erişim denetimlerini](SECURITY_AUDIT_REPORT.md) tamamla.
- [ ] [Yedekleme](BACKUP_AND_RECOVERY_GUIDE.md) görevini onaylı hesapta kur; ilk alarm, arşiv ve bağımsız geri yüklemeyi gör.
- [ ] Hedef commit, üretim ortam değişkenleri, migration durumu, uygulama sağlığı ve geri dönüş sürümü kontrol edilsin. Schema değişikliği gerekiyorsa ayrı canlı migration onayı alınsın.
- [ ] Kullanıcı onayından sonra push/deployment. Üretimde test satışı oluşturmadan giriş, yetki ve salt okunur rapor smoke testi. Sapmada yönlendirmeyi önceki onaylı sürüme döndür.
