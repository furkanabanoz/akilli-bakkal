# Koli/paket ve temel birim

Ürün profilindeki **Koli / paket** ekranı OWNER/MANAGER içindir. Örneğin “Koli 24'lü” tanımı 1 koli = 24 PIECE olarak açılır. Ağırlık ürünlerinde 1 paket = 0,125 KG gibi en çok 3 ondalıklı çarpan kullanılabilir. Ambalaj sayısı tam sayıdır; yarım koli yerine temel birim miktarı doğrudan girilir. Tanım stok, kasa, borç veya fiş oluşturmaz.

Çarpan ve temel birim tarihçe güvenliği için sabittir; yanlış tanım silinmez, arşivlenir. Farklı ad ve gerekiyorsa yeni barkodla doğru tanım açılır. Ambalajı olan ürünün temel birimi ürün düzenleme ekranından sessizce yeniden yorumlanamaz. Temel barkodlar aynı ekrandan değiştirilebilir; bağlı ambalaj barkodları korunur. Var olan bir adet barkodu koli barkoduna çevrilmez: yeni barkod gerekir. Mağaza kapsamı ve rol her yazımda sunucuda kontrol edilir.

## Alış

Alış formunda ürünün altından temel birim veya ambalaj seçilir. Ambalaj seçince fiyat alanı temizlenir; faturadaki gerçek **ambalaj fiyatı** girilir. Temel stok girişi önizlenir. Sunucu çarpanı ve ürün/birim ilişkisini kendi veritabanından okur; istemcinin çarpanına güvenmez.

KDV/iskonto ve toplam girilen ambalaj fiyatıyla mevcut hesaplayıcıda hesaplanır; stok temel miktarla artar. 31 TL'lik 6'lı pakette 6 × yuvarlanmış 5,17 = 31,02 TL hatası yapılmaz: toplam 31 TL, temel maliyet 5,166667 olarak saklanır. Fatura satırında ambalaj adı, çarpanı, adedi ve fiyatı snapshot olarak kalır. İdempotency, tedarikçi bakiyesi ve muhasebe mevcut transaction içindedir. Plain alışların fingerprint ve hesap akışı korunmuştur.

## Satış ve offline

Ürüne normal tıklamak temel birimi ekler. Ambalaj barkodu okutmak sabit temel miktarı aynı ürünün aktif sepetine ekler. Paketli ağırlık ürünü için sabit miktar bilindiğinden miktar penceresi gerekmez; normal ağırlık ürünü okutma davranışı korunur. İkincil temel barkodlar da tanınır. Stok rezervasyonu, undo, bekleyen sepet ve satış kuyruğu temel miktarlarla çalışır.

API/katalog eski `barcodes` dizisinde yalnızca temel birim kodlarını taşır. Yeni opsiyonel `packageBarcodes` alanı ayrı taşınır. Böylece eski bir istemci paket kodunu 1 adet sanmaz; yalnızca paketi tanımaz. Katalog schemaVersion 1 ve Dexie kayıtları korunur. Arşivlenen tanım gelecekteki katalog taramalarından çıkarılır, geçmiş/kuşkulu işlemler silinmez. Offline cache anında uzaktan değiştirilemez; eski cache'teki çarpan sabit olduğundan temel miktar anlamı değişmez.

Online Nakit/Kart/Veresiye/Çoklu ödeme ve mevcut completeSale akışı aynıdır. Offline yalnızca Nakit/Veresiye; queue payload'ı eski temel miktar formatındadır. PIN/cihaz/WebAuthn eklenmedi.

## Migration ve sınırlar

`20261218060000_add_product_package_conversions`: yeni ProductPackage, PurchaseItem nullable snapshot alanları, unitCost hassasiyeti 12,2 → 20,6. Genişletme eski değerleri matematiksel olarak aynen temsil eder; satış/kasa/muhasebe satırlarına DML yapılmadı. İzole geri yükleme üzerinde orijinal kolon/satır değerleri doğrulandıktan sonra ön onay kapsamında uygulandı. Production üzerinde test alışı/satışı oluşturulmadı.

Bu modül parti/SKT/FEFO değildir. Ürün başına barkod sınırı mevcut 20 sınırını korur. Gerçek fiziksel ambalaj barkodunun doğru basılması/seçilmesi işletme sorumluluğudur; yeni fiziksel POS/banka entegrasyonu yoktur.
