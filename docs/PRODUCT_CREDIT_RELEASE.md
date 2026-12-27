# Ürün Veresiye — Yayın Kapısı (27 Aralık 2026)

Durum: **NOT READY**. Ana branch `akilli-bakkal-son-surum` ve production DB değiştirilmedi.
Geliştirme: `development/product-credit`. Fiyat farkı belgesi/muhasebe politikası onaylanmadığından fiyat farkı tahsilatı kapalı; kart tersleme kapalı. Bunlar açık özellik olarak advertise edilmemelidir. Fiyat farkı ile kapanış yalnızca mali müşavir ve sözleşme/belge politikası onayından sonra ayrı iş olacaktır.

Yeni müşteri ürün veresiye aktivasyonu OWNER tarafından yalnızca ACTIVE muhasebe, sıfır mevcut parasal bakiye ve belgeli anlaşmayla yapılabilir. Varsayılan olarak yeni hesap etkinleştirme ekranı kullanılabilir; `PRODUCT_CREDIT_ACTIVATION_ENABLED=0` sunucu ortam değişkeni acil kapatma anahtarıdır. Bu anahtar fiyat farkı tahsilatını açmaz. Eski TL borçları otomatik dönüştürülmez.

## 1. İzole kabul ve kapsam

- Tam CI başarılı olmalı: TypeScript, unit, PostgreSQL, migration compatibility, yedek/restore/reset, Prisma validate, production build/trace, hedefli E2E, tam E2E ve güncel offline POS browser recovery suite. Atlanan testlerin koşulu açıkça kaydedilmeli.
- 8 ürün veresiye migration'ı: `20261227000000_product_credit`, `20261227000001_product_credit_rls`, `20261227000002_product_credit_document`, `20261227000003_product_credit_document_guard`, `20261227000004_product_credit_line_document_guard`, `20261227000005_product_credit_agreement`, `20261227000006_product_credit_ledger_link`, `20261227000008_product_credit_reversal_link`.
- Ayrı güvenlik migration'ı: `20261227000009_restrict_rls_trigger_execution`, `public.rls_auto_enable()` fonksiyonundan `PUBLIC`, `anon`, `authenticated` EXECUTE izinlerini kaldırır (fonksiyon mevcutsa); event trigger'ı değiştirmez. Gerçek Supabase'de migration sonrasında `has_function_privilege` ve Security Advisor ile doğrulanmalıdır.
- Mevcut müşteri borçlarının otomatik olarak dönüştürülmemesi ve legacy ledger bağlantılarının NULL kalması doğrulanmalı.
- Main ve development SHA'ları kaydedilmeli; main değiştiyse yeniden karşılaştırılmalı; force push kullanılmamalı.

## 2. Canlıya dokunmadan önce (yetkili operatör)

- Vercel production branch, otomatik yayın ayarı, aktif deployment SHA, sağlıklı önceki deployment ve rollback yolu doğrulansın. Yeni app, yeni kolonlar uygulanmadan başlatılmasın. Eski app ile şema uyumluluğu önce staging restore'da denenmeli.
- `DIRECT_URL` migration hesabı ve `DATABASE_URL` uygulama hesabı doğru Supabase projesine ait olmalı. URL/parola/anahtar loglara konmamalı. Yetkili, güvenli yerel ortamda iki bağlantının hedefini doğrulasın; farklı DB veya rol beklentisi varsa DUR.
- Gerçek production DB için şifreli yedek alınmış ve ayrı PostgreSQL ortamına geri yüklenerek doğrulanmış olmalı. Isolate CI yedeği production yedeği değildir.
- Restore edilmiş kopyada yeni migration'lar, app ve eski app birlikte sınanmalı. Cari, stok, kasa, muhasebe temel toplamları ve migration öncesi/sonrası satır sayıları karşılaştırılsın. Gerçek kayıtlar değiştirilmeden, yalnız onaylı ve güvenli kopyada test.
- `pnpm exec prisma migrate status`: beklenen 9 pending migration (8 ürün veresiye + 1 güvenlik) dışında drift, failed veya beklenmeyen migration varsa DUR. Aynı isimli migration değiştirildiyse DUR; checksum düzeltmek için geçmiş migration düzenleme veya otomatik resolve kullanma.

## 3. Rol ve şema kanıtı (salt okunur)

Migration sonrasında aşağıdaki sorguyu uygulamanın gerçek DB bağlantısı ve yönetim bağlantısı için ayrı oturumda çalıştır. Sonuçta parolalar bulunmamalı. Uygulama bağlantısının mevcut sunucu aracılı erişim modeline uygunluğu doğrulanmalı; yetkisiz frontend rollerine BYPASSRLS, sahiplik veya geniş policy eklenmemeli.

```sql
BEGIN READ ONLY;
SELECT current_database(), current_user, r.rolsuper, r.rolbypassrls
FROM pg_roles r WHERE r.rolname=current_user;
SELECT c.relname, c.relrowsecurity, pg_get_userbyid(c.relowner) AS table_owner,
       has_table_privilege(current_user,c.oid,'SELECT') AS role_has_select
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN
  ('ProductCreditLine','ProductCreditSettlement','ProductCreditSettlementLine')
ORDER BY c.relname;
SELECT tablename, policyname, roles, cmd FROM pg_policies
WHERE schemaname='public' AND tablename IN
  ('ProductCreditLine','ProductCreditSettlement','ProductCreditSettlementLine');
ROLLBACK;
```

Beklenen: üç finans tablosunda RLS etkin, doğrudan yetkisiz role açan policy yok. Backend trusted role erişimi staging'de gerçek uygulama fonksiyonuyla doğrulanmalı; production üzerinde test amaçlı role/izin yaratma veya test satırı ekleme yok.

## 4. Sıralı yayın

Yalnız yukarıdaki kanıtlar geçtikten ve yetkili operatör bakım penceresini/onayını verdikten sonra:

1. Yazma trafiğini koordine et; yedeğin güncelliğini kontrol et.
2. Onaylı SHA'da production migration'ları bir kez çalıştır (`pnpm exec prisma migrate deploy`). Başarısızsa dur, tekrar/resolve/drop yapma; hatayı incele. Migration status ve beklenen nesneleri doğrula.
3. Uygulama rolü ve salt okunur finansal mutabakat kontrolleri geçince main'i yalnız fast-forward güncelle; Vercel deployment SHA ve loglarını kontrol et.
4. Production smoke: mevcut müşterilerin, ürünlerin, satış, kasa, muhasebe sayfalarının açıldığını salt okunur doğrula; sentetik finansal yazmalar yalnız özel test mağazasında ayrıca açık onayla.
5. Sorunda yeni transaction'ları durdur; önce uyumlu önceki uygulama deployment'ına dön. Additive tabloları/kolonları aceleyle silme. DB restore, yeni işlemler kaybolabileceğinden yalnız değerlendirilmiş ve ayrı onaylı incident planı kapsamında.

Canlı veritabanı, migration ve Vercel erişimi bu geliştirme CI'sinde yoktur. Bu doküman gerçekleşmiş production doğrulaması yerine geçmez.
