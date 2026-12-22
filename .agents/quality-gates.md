# Kalite kapıları

- Tip: `pnpm exec tsc --noEmit`. Lint: `pnpm lint` veya ilgili dosyalar. Şema: `pnpm exec prisma validate`. İzole üretim derlemesi: `pnpm build`; farklı bundler sonucu varsayılan Turbopack yerine geçmez.
- Birim: `pnpm exec vitest run --config vitest.unit.config.mts`. Entegrasyon: `pnpm test:integration`. Tarayıcı: `pnpm test:e2e`. Offline: ilgili Playwright yapılandırması ve senaryosu. Komutları mevcut paket/konfigürasyonla doğrula.
- Veri yazan kontroller yalnızca doğrulanmış, ayrı disposable yerel PostgreSQL'de. Loopback tek başına yeterli değildir: DB adı, port, instance ve veri dizinini doğrula. Production bağlantısı veya gerçek veri kullanma.
- Finans: mizan, kasa, stok ve cari mutabakatı; iade ve ters kayıt, tekrar isteği, eşzamanlılık, dönem kilidi ve mağaza sınırı. UI: mobil/tablet/masaüstü, açık/koyu, klavye, taşma, loading/empty/error, gerçek kullanıcı akışı; HTTP 200 veya ekran görüntüsü tek başına kabul değildir.
- Diff ve güvenlik incelemesi, riskli değişikliklerde bağımsız inceleyici. Çalıştırılan komut, kapsam, sonuç ve çalıştırılmayan kontrolleri kaydet; bilinen başarısızlıkları gizleme. Doküman odaklı görevde uygulama yazma testleri zorunlu değildir.
