# Büyük veri performansı — 19 Aralık 2026

## Final Release — tarayıcı ve eşzamanlılık

20.000 ürünlü yerel büyük veri tarayıcı koşusunda üç örnekten POS hazır olma medyanı 627 ms, ürün adı arama 102 ms, barkod 233 ms, satış onayı 556 ms. Önceki `be65084` değerleri sırasıyla 628/130/297/862 ms. Gösterge paneli 469 ms, raporlar 675 ms ve muhasebe 478 ms; bunlar eski 400/560/450 ms örneklerine göre daha yavaş ölçüldü. Eşzamanlı test süreçleriyle aynı makinede çalıştırıldı; fark tek başına kod etkisi veya SLA değildir. 1/2/5/10 paralel Server Action P50/P95/P99 sonuçları [final sürüm raporunda](FINAL_RELEASE_REPORT.md).

## 20 Aralık — POS yerel stok hesabı

Bekleyen satışlar artık ürün kartı başına yeniden taranmıyor; miktar bir kez ürün bazında toplanıyor. Değişmeyen ürün nesneleri korunuyor ve kart sınırı 60. Son büyük veri Chromium E2E geçti. Aşağıdaki son örnek **medyan değildir**; aynı yerel sentetik veri hacmindeki eski medyanla referans amaçlı verilmiştir. Fark üretim SLA'sı veya nedensellik kanıtı değildir.

| Akış | `be65084` medyanı | Son tur, gözlenen üçüncü örnek |
|---|---:|---:|
| POS ilk kullanım | 628 ms | 611 ms |
| Ürün adı araması | 130 ms | 94 ms |
| Barkod | 297 ms | 133 ms |
| Satış onayı | 862 ms | 392 ms (TTFB 115,637 ms) |

Son production build'in offline varlıkları: JS 480.393 bayt, CSS 106.577 bayt (sıkıştırılmamış). Üretim ağ gecikmesi, çok kasalı eşzamanlı yük ve tam bundle profili ölçülmedi.

## v1.0 üretim derlemesiyle tarayıcı ölçümü

`node scripts/test-procurement.mjs --performance-browser` aynı 20.000 ürün, 100.000 satış, 500.000 satış kalemi, 5.000 müşteri ve 1.000.000 stok hareketine ek olarak 20.000 envanter, 100.000 yapay fiş ve 200.000 fiş satırı hazırladı. Yalnızca geçici PostgreSQL 18 ve yerel `next start` kullanıldı.

| İşlem | TTFB medyanı | Kullanılabilirlik/işlem medyanı | En yüksek (3 örnek) |
|---|---:|---:|---:|
| Gösterge paneli | 67 ms | 400 ms | 661 ms |
| Raporlar | 11 ms | 560 ms | 767 ms |
| Muhasebe | 8 ms | 450 ms | 467 ms |
| POS açılışı | 47 ms | 628 ms | 698 ms |
| Ürün arama API'si | 15 ms | 24 ms | 495 ms |
| POS ürün adı arama | — | 130 ms | 186 ms |
| POS barkod → sepet | — | 297 ms | 309 ms |
| Nakit satış → onay | 162 ms | 862 ms | 2.860 ms |

TTFB, Chromium istek zamanlamasının ilk baytıdır; Next.js akışlı çıktıda ekranın hazır olması anlamına gelmez. Hazır olma, hedef içerik veya POS arama alanının görünmesi/etkinliği; satışta sonuç bildiriminin görünmesidir. Ürün arama API süresi isteğin tamamlanıp JSON okunmasını kapsar. Tüm sayılar tek yerel makinede ve tek kullanıcıyla ölçüldü; Vercel veya eşzamanlı mağaza yükü taahhüdü değildir.

İlk tam hacim denemesinde kartların tümü aynı anda oluşturuluyordu: POS hazır olma **14.795 ms**, ad arama **6.064 ms**, barkoddan sepete **13.889 ms**; satış isteği test bütçesi içinde görülmedi. Sonraki koşuda en fazla 60 kart bir anda gösterildi, diğer kartlar sayfa kontrolleriyle erişilebilir kaldı ve barkod/ad araması bütün yerel kataloğu kullandı. Üç satış tamamlandı. İlk değerler tek başarısız koşunun gözlemi, sonraki değerler üç örneğin medyanıdır.

**20 Aralık:** Ürün arama API'si aşağıda ölçülen tekil mağaza+barkod indeksini doğrudan kullanıyor. Bu değişikliğin uçtan uca HTTP gecikmesi ölçülmedi; önceki SQL ölçümü yeni bir HTTP ölçümü değildir.

İzole PostgreSQL 18: **20.000 ürün, 100.000 satış, 500.000 satış kalemi, 5.000 müşteri ve 1.000.000 stok hareketi**. Üretim verisi kullanılmadı. Tekrar: `node scripts/test-procurement.mjs --performance`.

| SQL iş yükü | Medyan | En yüksek (5 ölçüm) |
|---|---:|---:|
| POS ürün adı aramasına örnek | 3,923 ms | 4,000 ms |
| Tam barkod | 0,011 ms | 0,013 ms |
| Günlük satış dashboard özeti | 0,201 ms | 0,203 ms |
| Dashboard stok, önce | 5,697 ms | 6,222 ms |
| Dashboard stok, sonra | 12,601 ms | 20,584 ms |
| 30 günlük ürün satışı raporu | 122,941 ms | 135,559 ms |
| Muhasebe kaynak satış örneklemi | 0,027 ms | 0,033 ms |
| Satış geçmişi, 90.000 satır atlama | 16,788 ms | 16,987 ms |
| Ürün stok hareketleri | 0,047 ms | 0,063 ms |

Bir ısınma ardından beş `EXPLAIN ANALYZE`. Bunlar tarayıcı veya HTTP süreleri değildir. Dashboard stok sorgusu 20.000 sonuç ve 1.977.789 bayt JSON yerine **1 sonuç ve 905 bayt** döndürdü. Veritabanı süresi arttı; ölçülen kazanç veri aktarımı ve Node.js'e taşınan sonuç büyüklüğüdür. Maliyet özeti de ayrı toplama sorgusuna alındı; onun bağımsız önce/sonra süresi ölçülmedi. Yeni indeks veya migration uygulanmadı.

Tekrar koşusunda dashboard stok medyanı 8,241 → 20,471 ms; sonuç boyutu değişmedi. Ölçümler yerel yüke duyarlı; üretim için gecikme garantisi değildir.

Muhasebe satırı, gerçek tam mizan/yevmiye ekranı ölçümü değildir; performans fikstüründe gerçek muhasebe fişleri veya dolu stok değerleme tablosu bulunmaz. POS'un yerel arama ve katalog yükleme süresi, eşzamanlı kullanıcı yükü, tam defter ve uçtan uca sayfa süreleri hâlâ açık.
