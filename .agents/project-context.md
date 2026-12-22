# Depo keşfi — 6cf271e

22 Aralık 2026: temiz `local-guncel`, upstream `origin/akilli-bakkal-son-surum` ile 0/0 (yerel ref'lere göre, fetch yapılmadı). Diğer worktree'ler bu görevin parçası değildir. Kök [AGENTS.md](../AGENTS.md) tek takip edilen AGENTS dosyasıdır.

[Paket](../package.json): Next 16.5.1 App Router, React 19.3, TypeScript 5, Prisma 7.10.1 + PostgreSQL pg adapter, pnpm 12.15.0. Supabase/Vercel çalışma hedefleridir; bu pilot uzaktaki hesap veya dağıtım durumunu doğrulamadı. Prisma bağlantı ve migration tanımı [prisma.config.ts](../prisma.config.ts), model [şema](../prisma/schema.prisma).

| Alan | Depoda gözlenen yüzey |
|---|---|
| Gösterge, analiz, asistan | [Workspace](../src/app/(workspace)), insights, reports ve export, smart-assistant, ürün analizi |
| Satış | [POS ve satış geçmişi](../src/app/(workspace)/sales); ödeme, fiş ve iade ayrıntısı, kampanya teklifi API'si |
| Katalog ve stok | [Ürünler](../src/app/(workspace)/products); barkod, paket, tedarikçi fiyatı, CSV/içe aktarma, stok hareketi/sayım, fiyat/kampanya/etiket; categories ve genel ürün arama |
| Cari ve alış | [Müşteri](../src/app/(workspace)/customers), [tedarikçi](../src/app/(workspace)/suppliers), ekstre uçları, [alış/siparişler](../src/app/(workspace)/purchases) |
| Kasa ve muhasebe | [Kasa/gider planı](../src/app/(workspace)/cash), [muhasebe](../src/app/(workspace)/accounting); mizan ve defter indirme uçları; [yevmiye](../src/lib/accounting/journal.ts), [yedek arşivi](../src/lib/backup/archive.ts) |
| Kimlik ve rol | Login, register, verify-email, forgot-password, reset-password, [personel](../src/app/(workspace)/staff) ve [NextAuth API](../src/app/api/auth) |
| Offline | [Offline API](../src/app/api/offline), [tarayıcı giriş noktası](../src/offline-entry.tsx), cihaz geçmişi; eski kurulum ve cihaz giriş yönlendirmeleri ayrı ekran değildir |

[Signature ekran matrisi](../SIGNATURE_DESIGN_PROGRESS.md) sayfa düzeyinde daha ayrıntılıdır; API/indirme uçları bağımsız ekran sayılmaz. Pilot statik envanterdir; her modülün işlevsel kabulü değildir. SKT/PARTİ/FEFO backlog dışında tutulur.

Test yüzeyi: [birim](../tests/unit), [entegrasyon](../tests/integration) ve [runner](../scripts/run-integration-tests.ts), [Playwright iş akışları](../tests/e2e), [offline tarayıcı senaryoları](../tests/offline). İzolasyon için [entegrasyon güvenliği](../tests/integration/safety.ts) ve [Playwright yerel erişim koşulları](../playwright.config.ts) incelenir.
