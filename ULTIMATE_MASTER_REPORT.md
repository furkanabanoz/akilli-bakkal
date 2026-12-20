# Akıllı Bakkal — 18 Aralık 2026 doğrulama raporu

**Test veri kapsamı:** Bu rapordaki mevcut ticari ve finansal kayıtlar gerçek işletme bakiyeleri değildir. Tarihsel farklılıklar test verisindedir; mağaza bazlı onaylı temizlik [reset rehberinde](PRODUCTION_DATA_RESET_GUIDE.md).

**Final Production Master:** Güncel mutabakat bulguları, uygulanan değişiklikler ve açık üretim engelleri [son raporda](FINAL_PRODUCTION_READINESS_REPORT.md).

**Ultimate Master Completion, 19 Aralık:** 19 Aralık salt okunur kontrolü yapılandırılmış canlı şemanın 41 migration ile güncel olduğunu gösterdi. Önceki bekleyen migration notları tarihsel kayıttır. [Güncel üretim hazırlığı ve açık kabul listesi](FINAL_PRODUCTION_READINESS_REPORT.md).

**Aşama 14’e ulaşıldı. Canlıya geçilmedi.** Bu rapor çalışma ağacını kapsar; yalnızca Git commit’lerinden oluşturulan bir sürüm aynı kapsamı taşımaz. [Günlük kullanım](docs/erp-kullanim.md) · [Ayrıntılı ilerleme](MASTER_PROGRESS.md)

## Başlangıç ve değişiklikler

Başlangıçta 32 uygulanmış migration, 135 değişmiş veya izlenmeyen dosya, çalışan çoklu ödeme, POS taslakları, yerel satış kuyruğu, stok, alış, cari ve muhasebe vardı. Kesintide yeniden açılış eski kişisel doğrulayıcıya bağlıydı.

| Alan | Uygulanan ve doğrulanan kapsam |
|---|---|
| 1–5 | PIN bağımlılığı olmayan offline açılış, kurtarma, şifreli yedek denemesi, sayım, fire, ambalaj dönüşümü, stok analizi, veresiye kontrolleri, fiyat geçmişi ve kampanya teklifinin satışta denetlenmesi. Uzun kesintide yeni kampanya teklifi üretilmez. |
| 6 | Taslak, onay, kısmi/tam teslim, kalan iptali, belge numarası, vade, ürün bazında geçmiş alış fiyatı karşılaştırması, ekstre, iade ve teslim süresi. Sipariş tek başına stok veya borç yaratmaz. Son 100 tamamlanan siparişte ölçüm fiziksel teslim değil, son faturanın kayıt zamanıdır. |
| 7–8 | Kesinleşmiş fişlerden yevmiye, devirli büyük defter, mizan ve finans özeti. Aylık hedef, sabit/değişken gider bütçesi, başabaş tahmini ve önceki aydan taslak. Taslak ödeme değildir. Kapanış reddedildiğinde form değerlerinin kaybolması düzeltildi. |
| 9–10 | CSV/XLSX önizleme ve toplu kayıt, iç EAN-13, haftalık ve aylık karşılaştırmalar, saat, kategori, ödeme ve iade analizleri. Bilinmeyen maliyet kâra katılmaz. Gün sınırı İstanbul saatine düzeltildi. |
| 11–12 | Rol ve mağaza kontrolleri, indirim, ödeme, iade, iptal ve gider denetim kayıtları. Siparişte arama ve 25 satırlık sayfalama, defterde 20.000 satır sınırı. Mobil analiz ekranı ve klavye ile barkod girişi sınandı. |

Eski PIN/cihaz kaydı akışı geri getirilmedi. Bu turda mevcut iş modülleri silinmedi. SKT/PARTİ/FEFO kapsam dışı.

## Finansal kontrol

Tedarikçi iadesinde mağaza kilidi altında tek işlem, kesinleşmiş alış satırını ve KDV bilgisini doğrular. Kümülatif paylaştırma son iadede kuruş farkını kapatır. Ortalama maliyetle stok azalır, cari borç brüt tutar kadar düşer. 320 borç, 153 ve 391 alacak; değerleme farkı yönüne göre 621. Denetim kaydı aynı işlemde yazılır. Kasa hareketi yoktur. Fazla ödeme alacak olarak kalır. Her alış satırı bağımsızdır; çok satırlı belgenin tümü tek işlem değildir.

391 kapalıyken geri alma, farklı mağaza ve kasiyer reddi, paralel aynı belge tekrarı, miktar uyuşmazlığı, kısmi/tam iade ve fazla iade sınandı. Tarayıcı örneği: 5 sipariş, 3 teslim, kalan 2 iptal, 1 iade → 24 TL cari bakiye. Hesap eşlemesi iç uygulama politikasıdır; mali müşavir onayı değildir.

## Veritabanı ve kurtarma

Canlıda satın alma siparişleri dahil 39 migration geçmişi ve sağlama toplamları ile tek açık kasa indeksi doğrulandı. Bu turda canlıya yeni migration uygulanmadı. Bekleyenler:

- [Tedarikçi iadeleri](prisma/migrations/20261218130000_supplier_returns/migration.sql): hareket türleri, cari bağlantılar, belge tekilliği ve satır kontrolleri.
- [Aylık planlar](prisma/migrations/20261218140000_monthly_plans/migration.sql): aylık hedef ve gider bütçesi.

Şifreli yedek: `2026-12-18T22-23-19-519Z-5d82312a6080`, 622091 bayt, SHA-256 `f6ff2fb3ea8419987476a235f2a61d9e6c9938f70ce4a84e3d971cbfb05154e2`. PostgreSQL 18 izole public geri yüklemesi: 46 tablo; iki migration sonrası mevcut 45 iş tablosunda satır sayıları ve eski değer özetleri korundu. Bu, harici kimlik sistemi veya tam üretim felaket kurtarma testi değildir. PostgreSQL enum eklemeleri doğrudan geri alınamaz; canlı geçiş yapılmadı.

## Aşama 13 — kanıt

- Vitest: 17 dosya, 37 birim testi. İzole PostgreSQL: 1 migration ve 61 entegrasyon testi. pg eşzamanlı istemci kullanımı uyarısı sürüyor.
- Chromium: 16 offline test ve 1 izole uçtan uca senaryo (tedarik, Excel, bütçe, analiz, 390 px ve barkod). Eski cihaz/PIN bağımlı kabul paketlerinin tümü çalıştırılmadı.
- Prisma validate, TypeScript, ESLint --quiet ve izole Next webpack üretim derlemesi geçti. Varsayılan Turbopack doğrulaması değildir. semver 6.3.2 düzeltmesi sonrası pnpm audit --prod bilinen açık bildirmedi; kapsamlı sızma testi değildir.

## Dosyalar ve sürüm geçmişi

Başlıca değişiklikler: [şema](prisma/schema.prisma), üretilen istemci, [iade servisi](src/lib/supplier-return.ts), [paylaştırma](src/lib/purchase-return.ts), [plan](src/lib/monthly-plan.ts), [tedarikçiler](src/app/(workspace)/suppliers), [alışlar](src/app/(workspace)/purchases), [muhasebe](src/app/(workspace)/accounting), [kasa](src/app/(workspace)/cash), [ürünler](src/app/(workspace)/products), [analiz](src/app/(workspace)/insights), [testler](tests), [izole çalıştırıcı](scripts/test-procurement.mjs), bağımlılıklar ve kilit dosyası.

Yerel commit’ler: 4118c79 offline, 6449fa3 yedek, a53b5af sayım, 5b09e41 fire, 96c08e5 stok analizi, 07a892a ambalaj, ae8b9bb iade, 0f70ee0 defter, 0cd16bc plan, 5c563a3 aktarım, 89dabd3 analiz, 0d06a5a tarayıcı testi. Önceden değişmiş dosyalar topluca commit edilmedi.

## Canlı kullanım öncesi açık kontroller

- [ ] Karma değişiklikleri ayırıp şema, istemci, bağımlılıklar ve ekranlarla temiz checkout üzerinde tüm testleri yeniden çalıştır.
- [ ] Zamanlanmış yedeği kur; anahtarın başka makinede kurtarılmasını, güncel yedeği ve geri dönüş planını doğrula.
- [ ] Muhasebe eşlemelerini ve dönem mutabakatını kontrol et. Bekleyen iki migration olmadan yeni sürümü canlıya açma.
- [ ] Harici Supabase RLS ve rol matrisi, bağımsız cihaz kuyrukları, kesinti ve yeniden başlatma, fiziksel fiş/etiket yazıcı, tüm mobil ve koyu tema ekranlarını doğrula. Bir tarayıcı başka cihazın gönderilmemiş satışlarını göremez.
- [ ] Eski kabul senaryolarını güncel kimlik akışına uyarla. Büyük veri performansını ve öneri kapsamını ayrıca değerlendir. Gerçek veride deneme satışı yapma.
