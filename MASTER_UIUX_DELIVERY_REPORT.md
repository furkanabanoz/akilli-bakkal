# Akıllı Bakkal v1.0 — Arayüz ve üretim adayı teslimi

**20 Aralık 2026 · Başlangıç: `be65084` · Sonuç: İzole ortamda doğrulandı; canlıya geçiş onayı verilmedi.**

## Kullanıcıya yansıyan değişiklikler

- Giriş ekranı, gösterge paneli, ortak navigasyon ve POS'un başlık, sepet ve arama alanları yeniden düzenlendi. Ortak açık/koyu tema diğer modüllere de yansıyor; her iş modülü ayrı baştan yazılmadı. 43 adres, beş ekran boyutu ve iki temada açıldı.
- Gösterge panelindeki `[object Object] satış işlemi` gösterimi gerçek satış adediyle düzeltildi. Tekrarlanan kart kaldırıldı, gerçek satış grafiği daha görünür hale getirildi.
- POS, bekleyen satışların miktarlarını ürün başına bir kez topluyor; değişmeyen ürün referanslarını koruyor. 60 kartlık görüntüleme sınırı korundu. Acil POS dışında çevrimdışı işlev eklenmedi.
- Muhasebe hazırlığında OWNER manuel giriş veya `type;id;balance` CSV dosyasıyla müşteri alacağını ve tedarikçi borcunu devredebiliyor. Önizleme yazma yapmıyor. Sunucu mağaza, kullanıcı, hesap, satır sınırı ve güncelliği doğruluyor. Aynı hedef yeniden uygulanırsa ek fiş üretilmiyor. Düzeltme önceki kayıtları silmez, farkı gerekçeli cari hareket ve dengeli fiş olarak ekler. Para tahsilatı ya da kasa hareketi oluşturmaz.
- İzole reset → hazırlık → müşteri 20,00 TL'den 15,00 TL'ye düzeltme → 25,00 TL tedarikçi devri → aktivasyon → ilk satış senaryosu geçti. Kapsam dışı cari, MANAGER/CASHIER ve eski önizleme reddedildi. Pasif 320 hesabıyla başlatılan toplu işlemde önceki satır da geri alındı. Bu akış negatif devirleri/avansları, alternatif karşı hesabı ve aktivasyon sonrası devir düzeltmesini kapsamaz.

## Öncesi ve sonrası

Görseller sentetik veriye sahip yerel Chromium'dan, görsel düzenleme öncesi ve sonrasında alındı. Öncesi görüntüsü tüm çalışma ağacının birebir `be65084` anlık kopyası değildir. Görüntüler yerel test çıktısıdır, Git'e eklenmedi.

| Ekran | Önce | Sonra |
|---|---|---|
| Giriş — 390 px, açık | [Önce](test-results/ui/before/login-390-light.png) | [Sonra](test-results/ui/after/login-390-light.png) |
| Gösterge paneli — 1366 px, açık | [Önce](test-results/ui/before/dashboard-1366-light.png) | [Sonra](test-results/ui/after/dashboard-1366-light.png) |
| POS — 390 px, koyu | [Önce](test-results/ui/before/sales-390-dark.png) | [Sonra](test-results/ui/after/sales-390-dark.png) |

430 rota/boyut/tema taşma kontrolü geçti (1920×1080, 1366×768, 1024×768, 768×1024, 390×844). 390 ve 1366 px'de, iki temada 172 axe taramasında ihlal raporlanmadı. Bu sonuç modal ve formun her etkileşim durumunun ya da manuel ekran okuyucunun test edildiği anlamına gelmez.

## Doğrulama

| Kontrol | Gerçek sonuç |
|---|---|
| TypeScript, ESLint, Prisma validation | Geçti |
| Production build | Geçti; 32/32, mevcut Turbopack izleme uyarıları sürüyor |
| Birim | 39 geçti |
| PostgreSQL entegrasyonu ve finansal mutabakat | 64 geçti |
| Migration compatibility | 1 geçti; 42 adım izole ortamda uygulandı |
| İşlevsel ve görsel Playwright | 6 geçti, emekli PIN/WebAuthn tarayıcı senaryosu atlandı |
| Desteklenen çevrimdışı Chromium | 16 geçti |
| Büyük veri tarayıcı E2E | Son tur 1 geçti; 20.000 ürün, 100.000 satış, 500.000 satış kalemi, 5.000 müşteri ve 1.000.000 stok hareketi |
| Şifreli yedek, geri yükleme ve 30 günlük rotasyon | Geçti; izole restore 48 public tablo, 47 iş tablosu migration kontrolünde korundu |

[Performans ölçümleri](PERFORMANCE_REPORT.md) ve [güvenlik kapsamı](SECURITY_AUDIT_REPORT.md) ayrı kayıtlıdır.

## Kod ve üretim kararı

- `e345307` — cari devir şeması ve servisi, manuel/CSV ekranı, ekstre/yaşlandırma, entegrasyon ve E2E, satış adedi düzeltmesi.
- `3d48e9f` — ortak görünüm, giriş/gösterge/POS, rezervasyon hesabı ve görsel matris. Tam dosya dökümü: `git diff --name-status be65084..HEAD`.
- Pilot öncesi [üretim kontrol listesi](PRODUCTION_DEPLOYMENT_CHECKLIST.md), [aktivasyon ve geri dönüş](PRODUCTION_ACTIVATION_GUIDE.md), [yedekleme](BACKUP_AND_RECOVERY_GUIDE.md) ve [donanım kabulü](MANUAL_ACCEPTANCE_CHECKLIST.md) tamamlanmalı. İlgili enum migration'ı yalnızca izole ortamda uygulandı. Yeni devir kayıtları yazıldıktan sonra eski sürümün bu enum değerini okuyabildiği varsayılmamalı.
- Gerçek HID okuyucu, 58/80 mm termal baskı, kasa çekmecesi ve varsa gerçek kart terminali; canlı yedek zamanlayıcısı, alarm teslimi, tüm erişim kombinasyonları ve eşzamanlı üretim yükü bu turda doğrulanmadı. Canlı Supabase'e erişilmedi; reset, migration, aktivasyon, push ve deployment yapılmadı.
