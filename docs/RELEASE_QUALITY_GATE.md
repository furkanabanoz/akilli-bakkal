# Akıllı Bakkal Enterprise — yayın kalite kapısı

**Ana sürüm dalı:** `akilli-bakkal-son-surum`. Bu doküman operasyonel süreçtir; tek başına GitHub branch protection veya Vercel dağıtım engeli oluşturmaz.

## Otomatik kontroller

`.github/workflows/isolated-financial-tests.yml` ana dal push'larında, ana dalı veya iki mevcut finans geliştirme dalını hedefleyen pull request'lerde çalışır. `workflow_dispatch` da ilan edilir; GitHub'un manuel çalıştırma erişimi repository default-branch yapılandırmasına bağlıdır. Workflow tamamen sentetik test verisi kullanır, `contents: read` dışında repository yazma yetkisi verilmez. Gerçek veritabanı anahtarı veya production sırları gerekmez.

- **financial:** Prisma generate, TypeScript, sıfır uyarılı ESLint, tüm birim testleri, gerçek izole PostgreSQL entegrasyonu, migration uyumluluğu, fiziksel hedef denetimi ve üç full-wipe senaryosu, tam şifreli yedek/restore/retention provası, Prisma validate, Turbopack build ve özel dosya trace kontrolü, hedefli ve tam Chromium E2E.
- **offline-browser:** izole sentetik sunucu üzerinde kalıcı sepetler, offline satış ve yeniden başlatma/recovery, senkronizasyon ve mağaza/kullanıcı/cihaz izolasyonu.

`--backup-restore` artık PowerShell gerektirmeden bağımsız CLI ile Linux ve Windows üzerinde çalışabilecek şekilde hazırlanmıştır. Kaynak ve geri yüklenen public tablo verileri karşılaştırılır; Türkçe/UTF-8 fikstürü dahildir. `_prisma_migrations`, sequence'ler, schema tanımları ve public dışı şemalar bu veri özeti kapsamında değildir. Windows DPAPI sarmalayıcısı ve gerçek zamanlanmış görev ayrı operatör kabulü ister.

## Zorunlu yayın kapısı (repository yöneticisi ayarı)

1. GitHub branch protection/ruleset üzerinde ana dal için PR üzerinden birleştirme ve **financial / offline-browser** kontrol sonuçlarını zorunlu tutun. Önce workflow'un bir gerçek koşuda görünür olmasını doğrulayın. Yönetici bypass ve acil rollback prosedürünü ayrıca belirleyin.
2. Vercel ana dal otomatik deployment sırasını inceleyin. Sadece bir push tetikleyicisine test eklemek, Vercel'in test tamamlanmadan dağıtım yapmasını otomatik olarak engellemez. Preview → kabul → onaylı production veya eşdeğer gerekli deployment check kullanılmalıdır.
3. Şema değişikliği varsa üretim migration sırasını, geri yükleme provasını ve önceki deployment SHA'sını doğrulayın. Bu sprintte şema/migration değişikliği yok.
4. Başarısız veya atlanan kontrolün kapsamını kaydedin; kullanıcıya gerçek sonuçları gösterin. Test ortamı sonuçları production performans SLA'sı değildir.

## Yerel komutlar (yalnızca doğrulanmış atılabilir PostgreSQL)

```sh
pnpm exec tsc --noEmit
pnpm lint --max-warnings=0
pnpm exec vitest run --config vitest.unit.config.mts
node scripts/test-procurement.mjs --integration
node scripts/test-procurement.mjs --migration-compatibility
node scripts/test-procurement.mjs --reset-integration --testNamePattern="PostgreSQL (verifies physical reset target|reconciles a fresh store|resets a legacy store|registers product credit sales)"
node scripts/test-procurement.mjs --backup-restore
pnpm exec playwright test --config=playwright.offline.config.ts
node scripts/test-procurement.mjs tests/e2e
```

Benchmark, CI kabulünden ayrı bir kanıt paketidir: `node scripts/test-procurement.mjs --performance-browser`. Yalnız sentetik 20.000 ürün ve bağımsız 1/2/5/10 tarayıcı kullanılmalıdır. TTFB, tıklama-istek, istek süresi ve yanıt-sonuç gecikmesi ayrı raporlanır; gerçek satış çakışmalarında stok ve muhasebe doğruluğu zaman hedefinden daha önceliklidir.
