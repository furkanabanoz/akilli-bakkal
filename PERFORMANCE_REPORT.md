# Büyük veri performansı — 19 Aralık 2026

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
