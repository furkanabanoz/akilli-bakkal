# Signature Edition — Ekran kabul matrisi

Kaynak: App Router sayfa dosyaları. İndirme ve API uçları ekran değildir. `—`: bu turda doğrulanmadı. Ortak kabuk veya renk uyarlaması tek başına yeniden tasarım kabulü değildir.

| Route | İnceleme | Token | Redesign | UX | Mobil | Tablet | Desktop | Dark | Boş | Yükleme | İşlev | Görsel | Açık iş |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `/` | Kod / Chromium | Evet | Yeni ana kompozisyon | Net ciro ve trend tek panelde; ikincil değerler ayırıcılarla gruplanır | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu ve masaüstü açık incelendi | Kasiyer ve boş veri görsel kabulü |
| `/accounting` | Kod / Chromium | Evet | Kısmi | Muhasebe bölümleri ve mizan | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra | Ekran bazlı görsel ve işlem kabulü |
| `/accounting/backups` | Kod / Chromium | Evet | Kısmi | Arşiv ve doğrulanmış geri yükleme ayrımı | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/cash` | Kod / Chromium | Evet | Kısmi | Beklenen nakit ve görev kısayolları | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Kapalı kasa, mobil koyu önce/sonra | Aktif kasa ve gider işlemi görsel kabulü |
| `/cash/plan` | Kod / Chromium | Evet | Yeni plan özeti | Bütçe ve gerçekleşen ayrı; gider geçmişi satırları | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Hedef kaydı ve sayfa açılışı | Mobil koyu önce/sonra | Dolu gider geçmişi ve bütçe aşımı görsel kabulü |
| `/categories` | Kod / Chromium | Evet | Yeni düzen | Tek kategori kapsam özeti | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu incelendi | Ekran bazlı görsel ve işlem kabulü |
| `/customers` | Kod / Chromium | Evet | Dizin öncelikli | Kayıt formu isteğe bağlı açılır | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra, masaüstü açık | Kayıt formu ve klavye işlemi kabulü |
| `/customers/[id]` | Kod / Chromium | Evet | Yeni cari başlık | Açık bakiye, yön ve işlem toplamları | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra | Pozitif/negatif bakiye ve tahsilat etkileşimi |
| `/forgot-password` | Chromium | — | — | Açılış | 390 px | 768 px | 1440 px | Üç genişlik | — | — | HTTP ve taşma | Görüntü alındı | Form gönderimi denenmedi |
| `/insights` | Kod / Chromium | Evet | Yeni düzen | Hafta ve ay karşılaştırmaları eşleştirildi | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu incelendi | Ekran bazlı görsel ve işlem kabulü |
| `/login` | Chromium | — | — | Form görünür | 390 px | 768 px | 1440 px | Üç genişlik | — | — | HTTP ve parola alanı | Tablet koyu | Oturum açma işlemi denenmedi |
| `/offline` | Chromium | — | — | Açılış | 390 px | 768 px | 1440 px | Üç genişlik | — | — | HTTP ve taşma | Görüntü alındı | Form gönderimi denenmedi |
| `/offline-setup` | Chromium | — | — | — | — | — | — | — | — | — | Satışa yönlendi | — | Ayrı ekran sunulmuyor |
| `/pos-devices` | Chromium | — | — | — | — | — | — | — | — | — | Satışa yönlendi | — | Ayrı ekran sunulmuyor |
| `/pos-devices/history` | Kod / Chromium | — | — | — | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/pos-offline` | Chromium | — | — | — | — | — | — | — | — | — | Satışa yönlendi | — | Ayrı ekran sunulmuyor |
| `/products` | Kod / Chromium | Evet | Yoğun liste düzeni | Durum kartları yerine kompakt filtre şeridi | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra incelendi | Filtre durumları ve klavye işlemi kabulü |
| `/products/[id]` | Kod / Chromium | — | — | — | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/products/[id]/edit` | Kod / Chromium | Evet | Kısmi | Form bölüm bağlantıları | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/products/[id]/packages` | Kod / Chromium | Evet | Yeni düzen | Temel birim, tanım formu ve kayıt listesi | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu incelendi | Ekran bazlı görsel ve işlem kabulü |
| `/products/[id]/stock` | Kod / Chromium | Evet | Kısmi | Stok işlem kısayolları | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra | Ekran bazlı görsel ve işlem kabulü |
| `/products/[id]/supplier-prices` | Kod / Chromium | Evet | Kısmi | Fiyat tablosu ve boş durum | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra; net maliyet görünür | Boş durum ve klavye işlemi kabulü |
| `/products/analysis` | Kod / Chromium | — | — | — | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/products/campaigns` | Kod / Chromium | Evet | Kısmi | Kapsam, indirim koşulları ve dönem | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu incelendi | Ekran bazlı görsel ve işlem kabulü |
| `/products/counts` | Kod / Chromium | Evet | Yeni düzen | Taslak formu ve durumlu sayım listesi | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu incelendi | Ekran bazlı görsel ve işlem kabulü |
| `/products/counts/[id]` | Kod / Chromium | Evet | Yeni düzen | İlerleme, filtre, CSV | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/products/import` | Kod / Chromium | — | — | — | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/products/labels` | Kod / Chromium | Evet | Kısmi | Ürün seçimi, baskı şablonu ve önizleme | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu incelendi | Ekran bazlı görsel ve işlem kabulü |
| `/products/new` | Kod / Chromium | Evet | Kısmi | Üç form bölümü, tek ana başlık | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/products/pricing` | Kod / Chromium | Evet | Kısmi | Kapsam, fiyat kuralı ve onay | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu incelendi | Ekran bazlı görsel ve işlem kabulü |
| `/purchases` | Kod / Chromium | Evet | Kısmi | Sipariş, geçmiş ve tedarikçi kısayolları | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Satın alma E2E geçti | Mobil koyu önce/sonra, masaüstü açık | Fatura formunun ayrıntılı görsel kabulü |
| `/purchases/orders` | Kod / Chromium | Evet | Kısmi | Sipariş geçmişi ve erişilebilir durum rozeti | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/register` | Chromium | — | — | Açılış | 390 px | 768 px | 1440 px | Üç genişlik | — | — | HTTP ve taşma | Görüntü alındı | Form gönderimi denenmedi |
| `/reports` | Kod / Chromium | Evet | Yeni dönem özeti | Net ciro vurgusu ve hizalı finans satırları | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra | Grafik ve dışa aktarma etkileşim kabulü |
| `/reset-password` | Chromium | — | — | Açılış | 390 px | 768 px | 1440 px | Üç genişlik | — | — | HTTP ve taşma | Görüntü alındı | Form gönderimi denenmedi |
| `/sales` | Kod / Chromium | Evet | Yeni ödeme hiyerarşisi | Barkod odağı, çalışma yüzeyi, belirgin genel toplam | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Dört ödeme yöntemi ve tekrar deneme | 1024 px çoklu ödeme incelendi | Tüm ödeme durumlarında görsel kabul |
| `/sales/history` | Kod / Chromium | Evet | Yeni işlem özeti | Tek filtre sonucu satırı, yeni satış üstte | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Masaüstü açık önce/sonra | İade ve iptal etkileşim kabulü |
| `/sales/history/[id]` | Kod / Chromium | Evet | Kısmi | Ekran fişi ve baskı yüzeyi ayrımı | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Görüntü alındı | Ekran bazlı görsel ve işlem kabulü |
| `/smart-assistant` | Chromium | Evet | Kısmi | Planlama ve bütçe ayar grupları | 390 px | — | 1440 px | Ekran görüntüleri | — | — | OWNER ekranı açıldı | Genel ekran görüntüsü | Tam görsel kabul |
| `/staff` | Kod / Chromium | Evet | Kısmi | Personel listesi öncelikli | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra | Ekran bazlı görsel ve işlem kabulü |
| `/suppliers` | Kod / Chromium | Evet | Dizin öncelikli | Kayıt formu isteğe bağlı açılır | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Sayfa açılışı | Mobil koyu önce/sonra, masaüstü açık | Kayıt formu ve klavye işlemi kabulü |
| `/suppliers/[id]` | Kod / Chromium | Evet | Yeni cari başlık | Bakiye birincil; teslim performansı ayrı | 390 px | 768 / 1024 px | 1366 / 1920 px | Beş genişlik | — | — | Satın alma ve stok iadesi E2E | Mobil koyu önce/sonra | Negatif bakiye ve ödeme etkileşimi |
| `/urun-ara` | Chromium | — | — | Açılış | 390 px | 768 px | 1440 px | Üç genişlik | — | — | HTTP ve taşma | Mobil koyu | Form gönderimi denenmedi |
| `/verify-email` | Chromium | — | — | Açılış | 390 px | 768 px | 1440 px | Üç genişlik | — | — | HTTP ve taşma | Görüntü alındı | Form gönderimi denenmedi |

Önceki kanıtlar ve ayrı Prisma Dev portal sorunu: [UI/UX ilerleme kaydı](./UI_UX_MASTER_PROGRESS.md). Tüm ekran kabulü açık.

Genel erişimli altı ek sayfa: 36 Chromium kontrolü, 24 [ekran görüntüsü](./test-results/signature-public/).

İzole OWNER satın alma ve Chromium matrisi geçti: 390, 768, 1024, 1366 ve 1920 px; her boyutta açık/koyu tema ve yatay taşma kontrolü. [Ekran görüntüleri](./test-results/ui/after/). HTTP ve düzen kontrolü, tam görsel veya işlevsel kabul yerine geçmez.

İzole kabul paketi 3/3 geçti: dört çevrimiçi ödeme yöntemi, kayıp satış yanıtı sonrası toparlanma ve parola sıfırlama. Çoklu ödeme sepeti 1024 ve 1440 px'de yakalandı ([ekran görüntüleri](./test-results/signature-acceptance/)).

Workspace erişim testi geçti: OWNER, MANAGER ve CASHIER izinli/izinsiz ekranları, mağaza kapsamı ve oturum durumları doğrulandı. Satın alma ve erişim paketi toplam 2/2 geçti. Migration öncesinde her geçici kümenin adı, loopback adresi, portu ve veri dizini doğrulandı.

Açık kabul: ekran başına ayrıntılı görsel inceleme ve düzeltme, aynı veriyle önce/sonra karşılaştırmaları, kapsamlı erişilebilirlik ve kalan ekran bazlı yeniden tasarım. Bu çalıştırmalar 57 bölümün tamamlandığını göstermez.

Ortak yükleme yüzeyi bölüm başlığı ve kayıt satırlarını taklit eden, hareket azaltma tercihine uyan bir iskelete dönüştürüldü. Ortak hata yüzeyinde uyarı ile yeniden deneme ve ana sayfa aksiyonları ayrıldı. Hata durumunun sentetik tarayıcı doğrulaması açık.

Finans ve yönetim turunda satın alma/ekran matrisi ve üç rolü kapsayan erişim testi 2/2 geçti. Muhasebe, raporlar, personel ve stok mobil koyu önce/sonra görüntüleri incelendi. Aynı test senaryoları korunmakla birlikte geçici kayıt kimlikleri farklıdır. Tedarikçi fiyatında ilk tasarımın mobilde maliyeti görünüm dışında bıraktığı görüldü; minimum tablo genişliği kaldırılıp satır içi sarmalama eklendi.

Cari ve satın alma için [önce](./test-results/ui/before/) ve [sonra](./test-results/ui/after/) görüntüleri aynı mevcut E2E senaryosuyla üretildi. Tutarlar ve iş akışı aynı; geçici veritabanları ayrı olduğundan rastgele kayıt kimlikleri ve kimlikten türetilen adlar farklı. Başarılı E2E testi değiştirilmedi.
