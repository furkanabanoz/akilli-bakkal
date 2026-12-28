# Bölgesel çalışma ve mağaza mimarisi — uygulama öncesi tasarım

Durum: keşif; davranış, şema ve ülke kuralları değiştirilmedi. İlk hedef mevcut Türkiye kurulumunun birebir korunması.

## Depodaki mevcut durum

- `Store` modelinde ülke, işletme para birimi, dil ve IANA saat dilimi yok. Store, bugünkü tenant/finansal kapsamdır; ayrı işletme ile fiziksel şube kavramlarını henüz ayırmaz.
- 28 Aralık 2026 kaynak taramasında 67 dosyada `Europe/Istanbul`, `tr-TR`, `TRY` veya `₺` eşleşti. Bu sayı bütün bölgesel bağımlılıkların sayısı değil; ayrıca TL yazılarını, tarih parse ve server-host tarih hesaplarını denetlemek gerekir.
- İş günü sınırları `src/lib/smart-assistant/time.ts`, `customer-credit.ts`, `supplier-performance.ts` ve stok/Asistan SQL sorgularında Türkiye'ye bağlı. SQL ile TypeScript aynı iş gününü hesaplamalı.
- `src/lib/smart-assistant/money.ts`, `product-labels.ts`, POS (web/offline), cari ekstre, muhasebe/rapor çıktı ve ürün aktarımı bölgesel tutar biçimlendirmesi içeriyor. Görüntüleme, parasal hesap ve giriş ayrıştırma ayrı kalmalıdır.

## Uygulama sırası

1. Mevcut Türkiye davranışını tutar, vergi, iş günü, tarih aralığı, belge ve offline satış senaryolarıyla sabitle. Geçmiş veri üzerindeki toplamların değişmediği kanıtlanmalı.
2. Yeni tenant için sunucuda doğrulanmış bölge profili tasarla: ülke, locale, ISO para birimi, IANA saat dilimi ve sürümlü finansal politika. Mevcut mağazaya Türkiye uyumlu varsayılanlar verilecek; additive migration yalnız izole PostgreSQL ve restore edilmiş kopyada doğrulanacak. Geçersiz profiller fail-closed; yetki ve audit şart.
3. Birim/parasal değerleri Decimal olarak koru. Bölgeler arası para birimi dönüşümü veya geçmiş kaydın para birimini yeniden etiketleme yok. Finansal faaliyet başladıktan sonra işletme para birimi değişikliğini genel ayar düğmesi olarak sunma; ayrı mutabakat/migrasyon politikası gerekir.
4. UTC kayıtları ile bölgesel iş günü/raporlama aralıklarını ayır; SQL sorgularında doğrulanmış ve bağlanan saat dilimi parametresi kullan. Yaz/kış saati, 23/25 saatlik gün, ay/dönem kapanışı, Türkiye regresyonları ve SQL/TypeScript eşitliği testleri.
5. POS ve offline profili kapsamlandır: mağaza/cihaz/kullanıcı ayrımı, sürüm ve eski bekleyen satışların doğru politika ile işlendiği kanıtlanmalı; ekran ayarı server yetkisi olmaz. CSV/XLSX/ekstre/etiket çıktıları açık locale/para birimi ile üretilmeli.
6. Ülke vergi/belge kurallarını ayrı sürümlü politikalara taşı; mali müşavir ve yetkili kaynakla doğrulanmamış yeni ülke için finansal özellik açma. Türkiye profilinde otomatik vergi oranı veya hesap planı değişikliği bu teknik refaktörün parçası değildir.
7. Çok şube: tenant/işletme, fiziksel şube, kasa ve depoyu birbirinden ayıran model üzerinde ayrı karar. Mevcut store tenant izolasyonu zayıflatılmamalı; şubeler arası transfer, stok/cari/kasa/muhasebe kapsamı ve konsolidasyon için ayrı kabul testleri gerekir.

## Yayın kapıları

Türkiye davranışı birebir, tenant/RBAC testleri, geçmiş mutabakat, offline sürüm uyumluluğu, bölgesel tarih/para testleri, izole migration/restore ve üretim derlemesi. Yeni bölgeler ayrı özellik anahtarıyla açılır; canlı migration veya yeni bölge aktivasyonu ayrı operatör onayı gerektirir. Teknik hazırlık, mevzuata uygunluk sertifikası değildir.
