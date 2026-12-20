# Akıllı Bakkal v1.0 — Final Release denetimi

Başlangıç: `82bca7d`. **Üretim onayı verilmedi.** Testler yerel ve geçici PostgreSQL üzerinde yürütüldü. Canlı Supabase'e erişilmedi; canlı reset, migration, aktivasyon, push ve deployment yapılmadı.

## Ekran ve modül durumu

43 adresin masaüstü açık tema ekran görüntüleri, benzer detay kimlikleri tekilleştirilerek dört temas paftasında incelendi: [1](test-results/ui/release-sheet-0.png), [2](test-results/ui/release-sheet-12.png), [3](test-results/ui/release-sheet-24.png), [4](test-results/ui/release-sheet-36.png). Bu inceleme ilk görünümü kapsar; her modal, hata, boş durum veya ekranın kaydırma altındaki her bölümünü kapsamaz. Paftalar yerel test çıktısıdır.

| Alan | Bu turdaki durum |
|---|---|
| Giriş, dashboard, navigasyon, POS | Önceki tasarım korundu. |
| Ürünler, ürün düzenleme, kategori | Görüntüler incelendi; mevcut tasarım korundu. Raf etiketi arama, form ve seçim alanları yenilendi; tekrarlanan sorgu parametresi sayfayı bozmaz. |
| Stok | Sayım listesi ve detayı, stok analizi, ürün stoğu ve paket görünümleri incelendi. |
| Müşteriler ve tedarikçiler | Liste ve detay görüntüleri incelendi. Tedarikçi fiyat kıyasının başlığı, boş durumu ve tablo hiyerarşisi düzenlendi. |
| Satın alma | Fatura ve sipariş ekranları incelendi; kısmi teslim ve iade regresyonu çalıştırıldı. |
| Satış geçmişi | Liste ve fiş ekranı incelendi; gerçek baskı ve cihaz arızası kabulü açık. |
| Kasa ve giderler | Kasa, gider ve aylık plan görünümleri incelendi. |
| Raporlar | Rapor ve işletme analizi görüntüleri incelendi. |
| Ön muhasebe | Muhasebe ve yedek durum görüntüleri incelendi. OWNER için aktivasyon sonrası mevcut devir düzeltmesi eklendi. |
| Personel | Personel listesi ve oluşturma formu görüntüsü incelendi. |
| Ayarlar ve diğer durumlar | Ayrı ayarlar rotası bulunmadı. Açılır tercihler ve bütün form/modal durumları için görsel kabul tamamlanmadı. |

Raf etiketi değişikliği: [önce, mobil açık](test-results/ui/after/products-labels-390-light.png) → [sonra, mobil açık](test-results/ui/products-labels-390-light.png) · [sonra, masaüstü koyu](test-results/ui/products-labels-1366-dark.png).

## Finansal bütünlük

Düzeltme yalnızca ACTIVE mağazada, doğrulanmış OWNER tarafından, normal ticari hareketi olmayan mevcut devir için yapılabilir. Önizleme muhasebe durumuna bağlıdır. Hedef sıfır, mevcut devri yeni bir fark fişiyle tersler; ilk fişi silmez veya değiştirmez. Cari hareket, 120/320 ile 500 karşılığındaki yevmiye ve denetim olayı aynı transaction içindedir. Geri tarih kabul edilmez. Kapanış kaydı ve genel dönem kilidi olmadığından kapalı dönem mekanizması doğrulanmadı; cari avans hesabı kullanılmadan negatif bakiyeler açılmadı.

## 20.000 ürün — eşzamanlı satış işlemi

Geçici PostgreSQL'de aynı kullanıcının aynı ürünün son birimi için paralel **Server Action çağrıları** ölçüldü. Her seviyede 10 dalga; süre satış ve beklenen stok reddini kapsar, tekrar isteği hariçtir. Tarayıcı/ağ süresi değildir. P95/P99 en yakın sıra yöntemi; küçük örneklerde üst kuyruk tahmini değildir.

| Çağrı | Örnek | P50 ms | P95 ms | P99 ms |
|---:|---:|---:|---:|---:|
| 1 | 10 | 12,99 | 18,67 | 18,67 |
| 2 | 20 | 14,75 | 26,32 | 29,01 |
| 5 | 50 | 20,01 | 28,11 | 33,77 |
| 10 | 100 | 31,92 | 47,85 | 67,04 |

Her dalgada tek başarı, diğer çağrılarda stok reddi; başarılı isteğin tekrarında aynı sonuç. Kontrol: 40 satış, 40 stok hareketi, 40 kasa hareketi, 40 borç/alacak dengeli fiş. Mevcut PostgreSQL paketi iki cihazın offline son stok yarışını, mükerrer müşteri tahsilatını ve eşzamanlı tedarikçi iadesini de kapsar. On bağımsız tarayıcı kasasıyla karma online/offline, ödeme ve iade yükü ölçülmedi.

## Güvenlik ve yayın kararı

[Erişim envanteri](RELEASE_ACCESS_INVENTORY.md) HTTP işleyicilerini ve Server Action işlemlerini tek tek listeler. Bu liste dinamik sonuç değildir; [güvenlik raporundaki](SECURITY_AUDIT_REPORT.md) seçili rol ve mağaza izolasyonu kanıtı korunur.

| Seviye | Açık konu | Kanıt veya kalan kabul |
|---|---|---|
| BLOCKER | Negatif devirler, müşteri/tedarikçi avansı ve kapalı dönem | Pozitif devir ve sınırlı tersleme test edildi; ayrı avans sınıflandırması/mahsup, hareketli cari düzeltmesi ve dönem kilidi yazılım kapsamı açık. |
| HIGH | Bağımsız kasalarda karma iş yükü | 180 çağrılı son stok senaryosu geçti; bağımsız oturumlar ve karma yük ayrı ölçülmeli. |
| HIGH | İşlem başına tam güvenlik matrisi | Envanter ve seçili testler var; envanterde doğrulanmış olarak etiketlenmemiş rol ve girdi kombinasyonları açık. |
| HIGH | Üretim yedekleme ve fiziksel kasa kabulü | 48 public tablo izole restore ve 30 günlük rotasyon geçti; üretim zamanlayıcısı, alarm teslimi, termal baskı, HID ve kasa çekmecesi [manuel kabul](MANUAL_ACCEPTANCE_CHECKLIST.md) gerektirir. Gerçek kart tahsilatı doğrulanmadı. |
| MEDIUM | Modal/detay durumları ve yardımcı teknoloji | Temel rotalar görüntülendi; bütün etkileşim durumları ve ekran okuyucu kabulü tamamlanmadı. |
| LOW | Test çalışma zamanı uyarıları | `pg` eşzamanlı sorgu deprecation uyarısı gözleniyor; PostgreSQL sürücü yükseltmesinden önce ele alınmalı. |

[Üretim doğrulama ve rollback listesi](PRODUCTION_DEPLOYMENT_CHECKLIST.md) ile [yedekleme ve alarm prosedürü](BACKUP_AND_RECOVERY_GUIDE.md) geçerlidir.

## Test ve commit kanıtı

- 39 birim, 65 PostgreSQL entegrasyonu, 1 migration uyumluluk, 16 offline Chromium ve 1 büyük veri tarayıcı testi geçti. 42 migration yalnızca izole ortamda doğrulandı. 48 public tablo şifreli yedekten geri yüklendi; 30 günlük rotasyon geçti.
- 6 işlevsel/görsel E2E geçti. Emekli PIN/WebAuthn tarayıcı senaryosu atlandı. 43 adres ve iki temada 430 taşma kontrolü geçti; 172 axe taramasında raporlanan ihlal yok.
- TypeScript, Prisma validation ve production build geçti. ESLint: 0 hata, 10 uyarı. Büyük veri tarayıcı testi 20.000 ürün ve 100.000 satışta çalıştı; [ölçümler](PERFORMANCE_REPORT.md).
- `20a0b57`: raf etiketleri, tedarikçi fiyatları ve tarayıcı regresyonu. `e875508`: aktif devir tersleme, mutabakat ve eşzamanlı satış. Değişen dosyalar: `git diff --name-status 82bca7d..HEAD`.
