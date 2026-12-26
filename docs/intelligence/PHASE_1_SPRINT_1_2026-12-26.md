# Phase 1 · Sprint 1 · 2026-12-26

## Durum

Phase 1 devam ediyor. Phase 0 yeniden başlatılmadı. Tüm çevrimiçi denemeler yalnızca `scripts/test-procurement.mjs` tarafından oluşturulan, loopback üzerinde çalışan geçici PostgreSQL 18 kümesi ve rastgele `AUTH_SECRET` ile yapıldı; production `DATABASE_URL` kullanılmadı.

## Sprint özeti

- **Sayfalar:** 45 route envanteri korunuyor. OWNER route matrisinde 34 benzersiz sayfa paterni gerçek tarayıcı navigasyonu ve HTTP response kontrolünden geçti. 45/45 nihai sayfa kabulü henüz tamamlanmadı; MANAGER/CASHIER tam rol shard’ları açık.
- **Handler’lar:** 18 handler envanteri korunuyor. Bu sprintte anonim, yetkili, tenant-scope ve payload-size kontrolleriyle birden fazla handler gerçek tarayıcı isteğinden geçirildi; 18/18 nihai handler kabulü henüz işaretlenmedi.
- **Bulunan sorunlar:**
  1. Local Prisma Dev concurrency koşusundaki iki `55P03` hatası gerçek PostgreSQL’de yeniden üretilemedi; geçici gerçek PostgreSQL’de concurrency testleri geçti. Kök neden Prisma Dev’in tek sorgu/tek transaction sınırlaması olarak doğrulandı.
  2. Smart Assistant E2E senaryosu kapalı disclosure içindeki linki doğrudan arıyordu; test gerçek kullanıcı akışına uygun biçimde finans/kârlılık panellerini açacak şekilde düzeltildi.
  3. Workspace erişim testi, aynı testte derin Smart Assistant akışlarını rol matrisiyle tekrar ederek 10 dakikayı aşıyordu. Tekrarlı derin akış varsayılan olarak ayrıştırıldı; derin akışlar `smart-assistant.spec.ts` içinde bağımsız çalışıyor.
- **Düzeltilen sorunlar:** Smart Assistant E2E disclosure akışı; workspace E2E navigasyon timeout/gözlemlenebilirliği; önceki sprintteki procurement tenant scope ve recommendation migration düzeltmeleri korunuyor.
- **Açık P0/P1:**
  - P1: Workspace role/tenant testinin OWNER/MANAGER/CASHIER shard’ları ayrı ayrı tamamlanmalı; mevcut tek büyük testte anonim denial matrisinin sonraki fazı bekliyor.
  - P1: Supplier/customer negative balance, advance, collection/payment reconciliation için gerçek PostgreSQL regression kanıtı genişletilmeli.
  - P1: 45 sayfanın kalan browser form/button/authorization kanıtları ve 18 handler matrix kapanışı.
  - P1: Backup/restore tatbikatı, 20.000 ürün/10 kasa performans koşusu ve fiziksel offline cihaz kabulü açık.

## Yeni kanıt

- `node scripts/test-procurement.mjs --integration`: **157 passed, 1 skipped, 0 failed**; gerçek PostgreSQL concurrency dahil.
- Güvenli çevrimiçi E2E ilk koşu: **8 passed, 2 failed**. Smart Assistant başarısızlığı düzeltildi.
- Smart Assistant hedefli tekrar: **1 passed**.
- Offline Chromium baseline: **16 passed**.
- Önceki Phase 0 kalite kapıları: TypeScript, Prisma, lint, build ve unit **508/508** geçti.

## Sonraki kesin görev

Workspace erişim testini role bazlı küçük shard’lara ayırıp OWNER, MANAGER ve CASHIER için gerçek browser/backend RBAC + tenant isolation kanıtını tamamlamak; ardından cari bakiye/avans/tahsilat/ödeme regression testlerini gerçek PostgreSQL harness’e eklemek ve matrix’te yalnızca kanıtlanan hücreleri kapatmak.
