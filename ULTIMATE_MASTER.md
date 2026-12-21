## Güncel kapsam — özgün talimata üstün gelir

SKT, PARTİ ve FEFO kapsam dışıdır. Uygulanmış migration'lar, mevcut tablolar ve kayıtlar korunur; SKT geçmiş ürün fire nedeni kalabilir. Sipariş önerilerinin tedarik ve açık sipariş bağlantısı satın alma aşamasında tamamlanır. Rutin güvenli geliştirmede aşamalar arasında onay beklenmez. Canlı veri silme ve izinsiz deployment yapılmaz.

# AKILLI BAKKAL — ULTIMATE MASTER ERP DEVELOPMENT

## 1. ANA GÖREV VE UYGULAMA ONAYI
Sen bu projenin kıdemli yazılım mimarı, full-stack geliştiricisi, veritabanı uzmanı, finansal sistem geliştiricisi, güvenlik uzmanı, UI/UX tasarımcısı ve test mühendisisin.

Görevin mevcut Akıllı Bakkal projesini gerçek işletme kullanımına hazır, profesyonel, güvenilir, hızlı, kapsamlı ve sürdürülebilir bir market ERP sistemine dönüştürmektir.

Bu prompt yalnızca planlama veya öneri talebi değildir. Mevcut proje üzerinde doğrudan uygulama yapmanı istiyorum.

### Genel uygulama onayım
Aşağıdaki işlemleri bu görev kapsamında önceden onaylıyorum:

- Projenin mevcut kaynak kodunu incelemek.
- Eksik özellikleri geliştirmek.
- Mevcut özellikleri iyileştirmek.
- Hataları düzeltmek.
- Gerekli dosyaları oluşturmak ve düzenlemek.
- Kullanılmayan kodları bağımlılıklarını doğrulayarak temizlemek.
- Gerekli ve güvenilir ücretsiz bağımlılıkları yüklemek.
- Prisma şemasını geliştirmek.
- Gerekli migration dosyalarını oluşturmak.
- Güvenli, veri kaybı oluşturmayan migration'ları yedekleme ve izole ortam doğrulaması sonrasında uygulamak.
- IndexedDB şemasını mevcut kayıtları koruyarak yükseltmek.
- Testler oluşturmak ve çalıştırmak.
- TypeScript, ESLint, Prisma ve build hatalarını düzeltmek.
- Arayüzleri geliştirmek.
- Performans optimizasyonları yapmak.
- Mantıksal geliştirme aşamalarını ayrı Git commit'leriyle kaydetmek.
- Teknik dokümantasyon oluşturmak.
Rutin geliştirme işlemlerinde sürekli onay isteme. Bir aşama tamamlandığında durup devam etmek için onay bekleme. Bir sonraki aşamaya otomatik geç.

Ancak mevcut iş verilerini silme, veritabanını sıfırlama, ücretli servis satın alma, gizli bilgileri paylaşma, geri dönüşü olmayan işlemler yapma veya izinsiz production deployment gerçekleştirme.

Bu görev mevcut test verilerinin silinmesini kapsamıyor.

---

# 2. MEVCUT PROJEYİ KORUMA
Mevcut teknik altyapı:

- Next.js
- React
- TypeScript
- Prisma
- PostgreSQL / Supabase
- IndexedDB / Dexie
- PWA
- Mevcut kimlik doğrulama ve kullanıcı yetkilendirme sistemi
- Git / GitHub
Mevcut çalışan özellikler arasında şunlar bulunuyor:

- Gösterge paneli.
- POS satış noktası.
- Satış geçmişi.
- Satış iadeleri ve iptalleri.
- Çoklu satış sepetleri.
- Akıllı çoklu ödeme dağılımı.
- Favori ürünler.
- Barkodsuz ürün filtresi.
- Hızlı miktar girişi.
- Akıllı nakit ödeme ve para üstü.
- Müşteri borç göstergesi.
- POS üzerinden hızlı borç tahsilatı.
- Ürün ve kategori yönetimi.
- Stok yönetimi.
- Tedarikçi yönetimi.
- Satın alma işlemleri.
- Kasa ve gider yönetimi.
- Muhasebe altyapısı.
- Raporlar.
- Personel yönetimi.
- Offline nakit ve veresiye satış.
- Otomatik senkronizasyon.
- Idempotency.
- Kullanıcı ve mağaza izolasyonu.
Önce mevcut kodu incele ve hangi özelliklerin gerçekten tamamlandığını belirle.

Yukarıdaki özellikleri gereksiz yere yeniden yazma.

Zaten mevcut olan bir özelliği yeniden oluşturmak yerine eksiklerini, hatalarını ve entegrasyonlarını düzelt.

---

# 3. KESİN ONLINE VE OFFLINE KURALLARI

## Online çalışma
İnternet bağlantısı varken mevcut sistem bütün özellikleriyle çalışmalıdır.

- Nakit ödeme.
- Kartlı ödeme kaydı.
- Veresiye ödeme.
- Çoklu ödeme.
- Çoklu sepetler.
- Ürün yönetimi.
- Stok yönetimi.
- Müşteri ve tedarikçi işlemleri.
- Satın alma.
- Kasa ve giderler.
- Muhasebe.
- Raporlar.
- Personel yönetimi.
Mevcut online ödeme yöntemlerini veya diğer çalışan özellikleri kaldırma.

Kartlı ödeme kaydı için fiziksel banka POS cihazı entegrasyonu oluşturma.

## Offline çalışma
İnternet veya elektrik kesintisi nedeniyle sunucuya erişilemediğinde bataryalı bilgisayar veya tablet üzerinde mevcut POS ekranı çalışmaya devam etmelidir.

Offline durumda yalnızca:

- Nakit satış.
- Veresiye satış.
tamamlanabilmelidir.

Kartlı ödeme, çoklu ödeme ve sunucu bağlantısı gerektiren diğer finansal işlemler offline durumda devre dışı olmalıdır.

İnternet geri geldiğinde normal online çalışma otomatik olarak devam etmelidir.

## Kesinlikle geri getirilmeyecek sistemler

- Fiziksel POS cihazı kaydı.
- POS cihazı eşleştirme.
- WebAuthn offline doğrulaması.
- Offline PIN.
- Offline güvenlik anahtarı.
- İnternet kesildiğinde yeniden giriş zorunluluğu.
- POS cihazları menüsü.
- Offline erişim kurulum menüsü.
Normal online kimlik doğrulamasını, kullanıcı rollerini ve sunucu tarafı yetki kontrollerini koru.

---

# 4. MASTER OFFLINE

## 4.1 Offline yeniden açılış
Mevcut açık POS ekranının offline çalışması korunmalıdır.

Bunun yanında, daha önce online giriş yapmış ve yerel kataloğu hazırlanmış bir kullanıcı aşağıdaki durumlarda offline POS ekranına yeniden erişebilmelidir:

- Sayfa yenileme.
- Tarayıcının kapanması.
- Tarayıcının yeniden açılması.
- Bilgisayarın yeniden başlatılması.
- İnternet kesintisi.
- Elektrik kesintisi sonrasında cihazın yeniden açılması.
Mevcut PWA, Service Worker ve IndexedDB altyapısını incele.

Mümkün olduğunca aynı POS bileşenini ve aynı satış deneyimini kullan.

Ayrı, bakımı zor ve birbirinden kopuk iki POS uygulaması oluşturma.

Gerekli uygulama dosyalarını ve offline çalışma kabuğunu güvenli şekilde önbelleğe al.

Offline ilk kullanım için daha önce başarılı online giriş ve katalog hazırlığı gerektiğini açıkça belirt.

Offline yerel oturumun fiziksel cihaz erişimine dayandığını ve sunucudan anlık yetki iptali kontrolü yapılamayacağını dokümante et.

## 4.2 Veri kurtarma
Aşağıdaki kayıtları kalıcı şekilde koru:

- Aktif satış sepetleri.
- Bekleyen satış sepetleri.
- Tamamlanmış offline satışlar.
- Senkronizasyon kuyruğu.
- Müşteri bilgileri.
- Ürün kataloğu.
- Favori ürünler.
- Yerel stok bilgileri.
- Açık kasa bilgileri.
- Belirsiz online satış işlemleri.
Tarayıcı depolama alanının silinmesi, cihaz arızası veya tarayıcının verileri tahliye etmesi durumunda yerel verilerin kesin olarak korunacağını iddia etme.

Desteklenen tarayıcılarda kalıcı depolama izni mekanizmasını değerlendir.

## 4.3 Senkronizasyon
Mevcut senkronizasyon sistemini geliştir:

- Otomatik bağlantı kontrolü.
- Otomatik yeniden deneme.
- Kontrollü exponential backoff.
- Bekleyen işlem sayısı.
- Son başarılı senkronizasyon zamanı.
- Başarısız işlem açıklamaları.
- Çakışan satışların yönetimi.
- Birden fazla tarayıcı sekmesinden eşzamanlı gönderim kontrolü.
- Mükerrer satış engelleme.
- Senkronizasyon tamamlandıktan sonra katalog yenileme.
Senkronizasyon sırasında satış kayıtları kaybolmamalıdır.

Belirsiz online satışlar yeni offline satışa dönüştürülmemelidir.

Sunucuda doğrulanmamış veya reddedilmiş işlemleri başarılı gösterme.

## 4.4 Senkronizasyon kontrol merkezi
Mevcut POS ekranında kompakt bir durum göstergesi oluştur.

Gösterilecek bilgiler:

- Online / Offline durumu.
- Bekleyen satış sayısı.
- Senkronize edilen satış sayısı.
- Hatalı veya çakışan işlem sayısı.
- Son senkronizasyon zamanı.
Yetkili kullanıcılar sorunlu işlemleri inceleyebilsin ve güvenli şekilde yeniden deneyebilsin.

Gereksiz cihaz yönetimi veya offline kimlik doğrulama menüsü oluşturma.

---

# 5. MASTER YEDEKLEME VE VERİ KURTARMA
Profesyonel bir yedekleme ve geri yükleme altyapısı oluştur.

## Yedekleme özellikleri

- Manuel veritabanı yedeği.
- Günlük otomatik yedekleme.
- Haftalık yedekleme.
- Aylık yedekleme.
- Yedekleme geçmişi.
- Son başarılı yedekleme zamanı.
- Yedekleme hata kayıtları.
- Yedek dosyası bütünlük kontrolü.
- SHA-256 doğrulaması.
- Güvenli şifreleme.
- Yapılandırılabilir saklama süresi.
- Farklı konumda yedek saklama desteği.
PostgreSQL için uygun pg_dump ve pg_restore altyapısını kullan.

Mevcut Supabase planının desteklediği yedekleme özelliklerini dikkate al.

Ücretli hizmeti zorunlu hale getirme.

Gerçek otomatik yedekleme çalışabilmesi için sürekli erişilebilir bir scheduler veya çalışma ortamı gerekiyorsa bunu yapılandırılabilir hale getir ve kurulum gereksinimlerini açıkça bildir.

Sadece kod oluşturulduğu için otomatik yedekleme çalışıyor iddiasında bulunma.

## Geri yükleme

- Yedeklerin geri yüklenebilirliğini izole veritabanında doğrula.
- Production veritabanına otomatik geri yükleme yapma.
- Geri yükleme öncesi açık kullanıcı onayı gerektir.
- Yedekleri herkese açık dizinlerde saklama.
- Veritabanı bağlantı bilgilerini ve şifreleri loglama.
- Yedek dosyalarını GitHub'a gönderme.
OWNER için yedekleme durumunu ve son doğrulama sonucunu gösteren kompakt yönetim ekranı oluştur.

---

# 6. MASTER STOK YÖNETİMİ

## 6.1 Profesyonel stok sayımı

- Yeni stok sayımı oluşturma.
- Kategori bazlı sayım.
- Barkodla hızlı sayım.
- Beklenen stok.
- Sayılan stok.
- Eksik ve fazla stok.
- Sayım taslağı.
- Sayımı bekletme.
- Sayım onayı.
- Sayım geçmişi.
- Sayım farkı raporu.
Sayım tamamlanmadan gerçek stok değiştirilmemelidir.

Onaylanan farklar mevcut stok hareketi ve muhasebe altyapısıyla uyumlu kaydedilmelidir.

Eşzamanlı satışların stok sayımını bozmasını engelle.

## 6.2 Fire ve zayi yönetimi
Aşağıdaki nedenleri destekle:

- Bozulma.
- Son kullanma tarihi geçmesi.
- Kırılma.
- Hasar.
- Kayıp.
- Hırsızlık.
- Diğer.
Her işlemde ürün, miktar, maliyet, açıklama, kullanıcı ve tarih saklanmalıdır.

Stoktan düşme ve finansal kayıtlar doğru oluşturulmalıdır.

Fire işlemlerini normal satış olarak kaydetme.

## 6.3 Son kullanma tarihi ve parti takibi
Gerekli ürünlerde isteğe bağlı parti ve son kullanma tarihi takibi oluştur.

- Parti numarası.
- Satın alma kaynağı.
- Giriş tarihi.
- Son kullanma tarihi.
- Parti miktarı.
- Kalan miktar.
- Maliyeti.
- Yaklaşan son kullanma tarihi uyarıları.
7, 15 ve 30 günlük uyarılar oluştur.

FEFO, yani son kullanma tarihi en yakın ürünün önce çıkması yaklaşımını destekle.

Mevcut stok değerleme yöntemini bozma. Fiziksel parti seçimi ile muhasebesel maliyet değerlemesini birbirine karıştırma.

Parti takibi gerektirmeyen ürünleri zorunlu olarak parti sistemine sokma.

## 6.4 Koli, paket ve adet dönüşümü
Örnek:

- 1 koli = 24 adet.
- 1 paket = 6 adet.
Koliyle satın alınan ürün adetle satılabilmelidir.

Ürün bazlı birim dönüşümleri ve gerekiyorsa farklı ambalaj barkodları tanımlanabilmelidir.

Stokları ortak temel birim üzerinden doğru hesapla.

Maliyet, KDV, alış fiyatı ve satış fiyatı hesaplamalarında dönüşümleri doğru uygula.

## 6.5 Akıllı sipariş önerileri
Aşağıdaki verileri kullan:

- Mevcut stok.
- Kritik stok seviyesi.
- Son 7, 30 ve 90 günlük satış hızı.
- Bekleyen satın alma siparişleri.
- Tedarik süresi.
- Güvenlik stoğu.
- Mevsimsel değişiklikler için yeterli geçmiş veri.
Önerilen sipariş miktarı ve tahmini stok tükenme tarihi hesapla.

Yeterli veri bulunmadığında kesin tahmin üretme.

Sistem otomatik satın alma yapmasın. Kullanıcı onayıyla satın alma taslağı oluşturabilsin.

## 6.6 Hareketsiz stok analizi

- 30 gündür satılmayan ürünler.
- 60 gündür satılmayan ürünler.
- 90 gündür satılmayan ürünler.
- Stokta bağlı kalan sermaye.
- Stok devir hızı.
- Fazla stok uyarıları.
- En hızlı ve en yavaş satılan ürünler.

---

# 7. MASTER VERESİYE VE CARİ HESAPLAR
Mevcut müşteri cari hesap altyapısını geliştir.

## 7.1 Müşteri yönetimi

- Müşteri borç limiti.
- Varsayılan ödeme vadesi.
- Müşteri notları.
- İletişim bilgileri.
- Aktif ve pasif müşteri durumu.
- Müşteri grupları.
- Son alışveriş tarihi.
- Son tahsilat tarihi.
- Toplam alışveriş tutarı.
- Mevcut borç.
- Gecikmiş borç.

## 7.2 Borç limiti kontrolü
Müşteri borç limitini aşacak veresiye satışlarda uyarı göster.

İşletme ayarlarına göre:

- Satışı engelleme.
- Yetkili kullanıcı onayı isteme.
- Yalnızca uyarı gösterme.
seçenekleri oluştur.

Offline durumda son bilinen müşteri borcu ve bekleyen offline veresiye satışları üzerinden tahmini limit kontrolü yap.

Sunucu senkronizasyonunda gerçek limit ve yetki kontrollerini yeniden değerlendir.

Çakışan işlemleri sessizce silme.

## 7.3 Vade ve borç yaşlandırma
Borçları aşağıdaki gruplarda göster:

- Vadesi gelmemiş.
- 1–30 gün gecikmiş.
- 31–60 gün gecikmiş.
- 61–90 gün gecikmiş.
- 90 günden fazla gecikmiş.
Mevcut cari hareketleri ve tahsilatları doğru şekilde ilişkilendir.

Vadesi tanımlanmamış eski kayıtlar için uydurma vade oluşturma.

## 7.4 Tahsilat ve müşteri ekstresi

- Kısmi tahsilat.
- Tam tahsilat.
- Tahsilat geçmişi.
- Tarih aralığına göre müşteri ekstresi.
- Açılış ve kapanış bakiyesi.
- Satış ve iade hareketleri.
- PDF ve CSV dışa aktarma.
- Yazdırılabilir müşteri hesap özeti.
Tahsilatı yeni satış geliri olarak kaydetme.

Mevcut kasa, cari hesap ve muhasebe hareketlerini doğru kullan.

Offline tahsilat geliştirme. Offline finansal işlemler yalnızca nakit ve veresiye satışla sınırlı kalmalıdır.

## 7.5 Borç hatırlatma
Müşteri için düzenlenebilir borç hatırlatma mesajı oluştur.

WhatsApp üzerinden kullanıcı onayıyla paylaşılabilir hale getir.

Otomatik mesaj gönderme veya ücretli mesajlaşma servisi kullanma.

---

# 8. MASTER FİYATLANDIRMA

## 8.1 Maliyet ve fiyat geçmişi
Her ürün için:

- Önceki alış fiyatı.
- Güncel alış fiyatı.
- Ortalama stok maliyeti.
- Önceki satış fiyatı.
- Güncel satış fiyatı.
- Fiyat değişim tarihi.
- Değişikliği yapan kullanıcı.
- Fiyat değişikliği nedeni.
bilgilerini takip et.

## 8.2 Akıllı fiyat önerileri
Ürün için hedef kâr oranı veya hedef brüt kâr marjı belirlenebilsin.

Maliyet üzerine kâr oranı ile satış üzerinden kâr marjını birbirine karıştırma.

KDV dahil ve hariç fiyatları doğru hesapla.

Yeni alış fiyatı geldiğinde önerilen satış fiyatını hesapla.

Mevcut satış fiyatını otomatik değiştirme.

Kullanıcı onayıyla tekil veya toplu fiyat güncellemesi yapılabilsin.

## 8.3 Zararına satış kontrolü

- Maliyetin altında satış uyarısı.
- Düşük kâr marjı uyarısı.
- İndirim sonrası kârlılık kontrolü.
- Maliyeti bilinmeyen ürün uyarısı.
- Yetkili kullanıcı onayı.
- Olağan dışı fiyat değişikliği denetimi.
Maliyeti bilinmeyen ürünü sıfır maliyetli kabul ederek sahte kâr oluşturma.

## 8.4 Kampanya sistemi
Mevcut satış hesaplayıcısıyla uyumlu şekilde:

- Yüzdelik indirim.
- Sabit tutarlı indirim.
- Belirli ürünlerde kampanya.
- Kategori bazlı kampanya.
- Tarih aralıklı kampanya.
- Belirli miktarda alıma indirim.
- 3 al 2 öde.
- İkinci ürüne indirim.
Kampanya çakışmalarını, önceliklerini ve maksimum indirim sınırlarını belirle.

Kampanyaların satış, iade, KDV ve muhasebe hesaplarını doğru yönet.

Offline kampanyalar yalnızca daha önce senkronize edilmiş, geçerliliği doğrulanabilir ve mevcut offline finansal snapshot sistemiyle uyumlu kampanyalarla sınırlı olmalıdır.

## 8.5 Toplu fiyat yönetimi

- Kategoriye göre fiyat güncelleme.
- Tedarikçiye göre filtreleme.
- Yüzdelik artış ve azalış.
- Hedef marja göre fiyat önerisi.
- Fiyat yuvarlama kuralları.
- Değişiklik önizlemesi.
- Toplu işlem onayı.
- Fiyat değişiklik geçmişi.

---

# 9. MASTER TEDARİKÇİ VE SATIN ALMA
Mevcut tedarikçi ve satın alma sistemini geliştir.

- Satın alma siparişi taslağı.
- Sipariş onayı.
- Siparişin kısmen teslim alınması.
- Tam teslim alma.
- Sipariş iptali.
- Alış faturası numarası.
- Alış fiyatı geçmişi.
- Tedarikçi bazlı ürün fiyat karşılaştırması.
- Tedarikçi borçları.
- Ödeme vadeleri.
- Tedarikçi hesap ekstresi.
- Tedarikçiye ürün iadesi.
- Tedarikçi performansı.
- Teslim süresi analizi.
Sipariş oluşturmak gerçek stok artışı veya tedarikçi borcu oluşturmamalıdır.

Gerçek teslim alma ve finansal belge kaydı sırasında ilgili stok ve cari hareketleri oluştur.

Aynı satın alma işleminin iki defa işlenmesini engelle.

Mevcut stok değerleme ve muhasebe altyapısını kullan.

---

# 10. MASTER MUHASEBE VE FİNANSAL DOĞRULUK
Mevcut muhasebe altyapısını yeniden yazmadan kapsamlı şekilde denetle ve eksiklerini tamamla.

## 10.1 Muhasebe temel sistemi

- Hesap planı.
- Yevmiye kayıtları.
- Borç ve alacak hareketleri.
- Çift taraflı muhasebe.
- Açılış bakiyeleri.
- Kasa hesapları.
- Banka hesapları.
- Müşteri alacakları.
- Tedarikçi borçları.
- Stok hesapları.
- Satış gelirleri.
- Satılan malın maliyeti.
- Giderler.
- KDV hesapları.
- İade ve iptal kayıtları.

## 10.2 Finansal raporlar

- Mizan.
- Büyük defter.
- Yevmiye defteri.
- Gelir tablosu.
- Bilanço.
- Nakit akış özeti.
- Brüt kâr.
- Net kâr.
- Stok değerleme raporu.
- Müşteri alacakları.
- Tedarikçi borçları.
- Kasa ve banka bakiyeleri.
Mevcut verilerin kapsamı yetersizse raporlarda bunu açıkça belirt.

Gerçek muhasebe verisi ile tahmini işletme analizini birbirine karıştırma.

## 10.3 Finansal bütünlük kuralları

- Her kesinleşmiş yevmiye kaydında toplam borç ve alacak eşit olmalıdır.
- Satış, iade, tahsilat, satın alma, tedarikçi ödemesi ve gider hareketleri doğru ilişkilendirilmelidir.
- Aynı finansal olay için mükerrer muhasebe kaydı oluşmamalıdır.
- Kesinleşmiş kayıtlar kontrolsüz düzenlenmemelidir.
- Düzeltmeler uygun ters kayıt veya düzeltme hareketiyle yapılmalıdır.
- Finansal hesaplamalarda Decimal kullanılmalıdır.
- Geçmiş işlemler güncel ürün fiyatları üzerinden yeniden hesaplanmamalıdır.
- İşletme tarihleri Europe/Istanbul zaman dilimine göre doğru raporlanmalıdır.
- UTC saklama ve yerel raporlama tutarlı olmalıdır.
Türkiye'deki resmi muhasebe, e-Fatura, e-Arşiv ve mali cihaz yükümlülükleri için doğrulanmamış uyumluluk iddiasında bulunma.

Bu sistem ön muhasebe ve işletme yönetimi amaçlıdır. Resmi mali müşavir ve mevzuat gereksinimlerinin yerini aldığı iddia edilmemelidir.

---

# 11. MASTER KASA VE GİDER YÖNETİMİ

## 11.1 Gün sonu kasa mutabakatı

- Kasa açılış bakiyesi.
- Nakit satışlar.
- Nakit iadeler.
- Nakit tahsilatlar.
- Tedarikçi ödemeleri.
- Nakit giderler.
- Manuel kasa girişleri.
- Manuel kasa çıkışları.
- Beklenen kasa tutarı.
- Sayılan gerçek kasa tutarı.
- Kasa açığı veya fazlası.
- Fark açıklaması.
- Yetkili kullanıcı onayı.
- Kasa kapanış raporu.
Bekleyen offline satışlar varken kasa kapanışının finansal tutarlılığını koru.

Senkronize edilmemiş satışlar göz ardı edilerek hatalı kasa kapanışı oluşturulmasın.

## 11.2 Gider yönetimi

- Gider kategorileri.
- Sabit giderler.
- Değişken giderler.
- Tekrarlanan gider taslakları.
- Aylık gider bütçesi.
- Gerçekleşen giderler.
- Bütçe aşımı uyarıları.
- Gider geçmişi.
- Tarih ve kategori filtreleri.
Tekrarlanan giderleri gerçekten ödenmeden ödenmiş kabul etme.

## 11.3 İşletme başabaş noktası
Sabit giderler ve katkı payı üzerinden tahmini başabaş cirosu hesapla.

Yeterli finansal veri bulunmadığında uyarı göster.

Günlük ve aylık satış hedefleri oluşturulabilsin.

---

# 12. MASTER ÜRÜN YÖNETİMİ

## 12.1 Excel ve CSV işlemleri

- Toplu ürün içe aktarma.
- Toplu ürün güncelleme.
- Excel ve CSV şablonu.
- Sütun eşleştirme.
- Barkod çakışma kontrolü.
- Mükerrer ürün kontrolü.
- Geçersiz satırların raporlanması.
- İşlem önizlemesi.
- Başarılı ve başarısız kayıt özeti.
Toplu ürün aktarımında mevcut stok ve muhasebe kayıtlarını kontrolsüz değiştirme.

Stok miktarı değişiklikleri gerekiyorsa uygun stok hareketi veya açılış envanteri sürecini kullan.

## 12.2 Barkod yönetimi

- Bir ürüne birden fazla barkod.
- Ambalaj bazlı barkod.
- Barkodsuz ürün desteği.
- İşletme içi barkod oluşturma.
- Barkod çakışmalarını engelleme.
- Barkod arama ve hızlı ürün erişimi.

## 12.3 Raf etiketi ve ürün etiketi
Yazdırılabilir etiket sistemi oluştur.

- Ürün adı.
- Satış fiyatı.
- Birim fiyatı.
- Barkod.
- İsteğe bağlı kategori.
- Fiyat güncelleme tarihi.
- Toplu etiket seçimi.
- A4 etiket şablonu.
- Yapılandırılabilir termal etiket ölçüleri.
Fiziksel yazıcı donanımı veya özel ücretli yazıcı servisi zorunlu olmasın.

## 12.4 Satış fişi
Mevcut satış verilerinden yazdırılabilir satış özeti oluştur.

- Ürünler.
- Miktarlar.
- Birim fiyatlar.
- İndirimler.
- KDV.
- Toplam.
- Ödeme yöntemi.
- Alınan nakit.
- Para üstü.
- Satış numarası.
- Tarih.
- İşletme bilgileri.
Bu çıktıyı doğrulanmış mali fiş veya resmi fatura olarak tanıtma.

---

# 13. MASTER İŞLETME VE AKILLI ASİSTAN
Mevcut gösterge panelini kapsamlı karar destek merkezine dönüştür.

## 13.1 Finansal göstergeler

- Bugünkü net ciro.
- Haftalık net ciro.
- Aylık net ciro.
- Brüt kâr.
- Net kâr.
- Giderler.
- Kasa bakiyesi.
- Banka bakiyesi.
- Toplam müşteri alacağı.
- Toplam tedarikçi borcu.
- Stok maliyet değeri.
- Ortalama sepet tutarı.
- Satış adedi.
- İade oranı.

## 13.2 Satış analizleri

- Saatlik satış yoğunluğu.
- Günlük satış yoğunluğu.
- Haftalık karşılaştırmalar.
- Aylık karşılaştırmalar.
- Kategori performansı.
- En çok satılan ürünler.
- En çok kazandıran ürünler.
- En düşük kârlı ürünler.
- Satış trendleri.
- Ödeme yöntemlerine göre dağılım.
- Ortalama müşteri sepeti.

## 13.3 Akıllı Bakkal Asistanı

V1 mevcut kapsamıyla tamamlandı. Uygulanan özellikler ve doğrulama: [V1 ilerleme kaydı](MASTER_PROGRESS.md#akıllı-asistan-v1--tamamlandı-canlı-yayın-bekliyor).

### V2 geliştirme listesi

- **Stok ve tedarik:** Hareketsiz, yavaş, hızlı ve fazla stok; stoksuz günü satışsız günden ayırma; dönemsel ve mevsimsel talep ile daha kapsamlı stok tükenme tahmini. Tüm katalogda bütçe optimizasyonu, doğrulanmış teslim süreleri ve tedarikçi bazlı toplu taslak.
- **Satış, kârlılık ve kampanya:** Ürün ve kategori sıralamaları, ortalama sepet, saat/gün yoğunluğu, haftalık satış tahmini, çapraz satış ve kampanya öncesi/sonrası ölçüm. Maliyet artışına bağlı fiyat incelemesi ve kâr etkisi; düzenlemeye tabi ürünlerde promosyon kısıtları.
- **Cari ve finans:** Belge bazında vadesi geçmiş müşteri alacakları, yaklaşan tedarikçi ödemeleri, tahsilat önceliği, avans ve mahsup ayrımı, daha kapsamlı nakit projeksiyonu ve muhasebe/stok/cari mutabakatı.
- **Anomali ve operasyon:** Satış, iade, indirim, stok, gider ve cari sapmaları; başarısız yedekler, bekleyen offline satışlar ve senkronizasyon sorunları. Veri kapsamı yetersizse durumunu açıkça göster.
- **Öneri ve arayüz:** Kategori, önem, etki, güven ve açıklanabilir kanıt; çözülen önerinin takibi, geniş mağaza ayarları, daha fazla Türkçe soru kalıbı ve yetki kapsamlı kalıcı sohbet. Offline görünüm eklenirse eski sonuçları açıkça işaretle ve kesinleşmemiş satışları finansal kayda katma.
- **Performans ve doğrulama:** Mağaza ve yetki kapsamlı TTL önbellek, güncelleme sonrası geçersizleştirme ve mevcut ücretsiz katmanda büyük veri/yük ölçümü.

V2 de mevcut ücretsiz altyapıda kalır; harici AI servisi kullanmaz. Asistan kendiliğinden fiyat değiştirmez, borç silmez, ödeme veya satın alma gerçekleştirmez. SKT/PARTİ/FEFO kapsam dışıdır.

## 13.4 Uzaktan işletme takibi
OWNER rolündeki kullanıcı telefon, tablet veya bilgisayar üzerinden işletmenin durumunu güvenli şekilde takip edebilsin.

Mobil gösterge paneli kompakt ve kullanışlı olmalıdır.

Mevcut web uygulamasını kullan. Ayrı Android veya iOS uygulaması oluşturma.

---

# 14. MASTER PERSONEL VE GÜVENLİK
Mevcut OWNER, MANAGER ve CASHIER rollerini koru.

Gerekli yerlerde mevcut rol sistemini geliştir.

## Yetki kontrolleri

- Satış yapma.
- Satış iadesi.
- Satış iptali.
- İndirim uygulama.
- Fiyat değiştirme.
- Maliyet görüntüleme.
- Müşteri tahsilatı.
- Tedarikçi ödemesi.
- Stok düzeltme.
- Fire kaydı.
- Kasa açma ve kapatma.
- Muhasebe görüntüleme.
- Rapor görüntüleme.
- Yedekleme yönetimi.
- Personel yönetimi.
Yetki kontrolünü yalnızca arayüzde yapma. Sunucu tarafında da doğrula.

## Denetim kayıtları
Aşağıdaki önemli işlemleri kayıt altına al:

- Fiyat değişiklikleri.
- Stok düzeltmeleri.
- İndirimler.
- İadeler.
- İptaller.
- Tahsilatlar.
- Giderler.
- Kasa farkları.
- Yetki değişiklikleri.
- Finansal düzeltmeler.
- Yedekleme ve geri yükleme işlemleri.
İşlemi yapan kullanıcı, zaman, işlem türü ve gerekli referanslar saklanmalıdır.

Gizli bilgileri, şifreleri veya gereksiz kişisel verileri loglama.

## Güvenlik denetimi

- Mağaza bazlı veri izolasyonu.
- Kullanıcı bazlı yetkilendirme.
- Server Action güvenliği.
- API güvenliği.
- Input validation.
- Rate limiting.
- Session güvenliği.
- XSS ve CSRF riskleri.
- SQL injection riskleri.
- IDOR riskleri.
- Supabase erişim politikaları ve RLS.
- Hassas çevre değişkenleri.
- Bağımlılık güvenliği.
- Yetkisiz finansal işlemlerin engellenmesi.
Offline çalışma için gereksiz cihaz doğrulama veya PIN sistemini geri getirme.

---

# 15. MASTER ARAYÜZ VE KULLANIM KOLAYLIĞI
Bütün uygulamayı ortak tasarım diliyle değerlendir.

Tasarım hedefleri:

- Kompakt.
- Zarif.
- Profesyonel.
- Modern.
- Hızlı.
- Tutarlı.
- Mobil uyumlu.
- Tablet uyumlu.
- Dokunmatik ekran uyumlu.
- Açık ve koyu tema uyumlu.
Mevcut beğenilen tasarımları gereksiz yere değiştirme.

## Ortak arayüz standartları

- Tutarlı butonlar.
- Tutarlı tablo yapıları.
- Tutarlı filtreler.
- Tutarlı form alanları.
- Arama.
- Sayfalama.
- Tarih filtreleri.
- Boş durum ekranları.
- Yüklenme durumları.
- Anlaşılır hata mesajları.
- Başarılı işlem bildirimleri.
- Tehlikeli işlem onayları.
- Klavye erişilebilirliği.
- Türkçe dil tutarlılığı.
- Türk lirası biçimlendirmesi.
- Türkçe tarih biçimlendirmesi.
Gereksiz büyük kartlar, boş alanlar, animasyonlar ve ekranı kalabalıklaştıran bileşenler oluşturma.

Sidebar'ı sade tut.

Yeni özellikleri mümkün olduğunca ilgili mevcut modüllerin içerisinde grupla.

Her küçük özellik için yeni sidebar bağlantısı oluşturma.

POS ekranının mevcut hızını ve kullanım kolaylığını koru.

---

# 16. MASTER PERFORMANS VE TEKNİK KALİTE
Uygulamanın büyüyen veri miktarlarında performanslı çalışmasını sağla.

- Gereksiz veritabanı sorgularını azalt.
- N+1 sorgularını düzelt.
- Gerekli veritabanı indekslerini incele.
- Sayfalama kullan.
- Büyük veri listelerini kontrollü yükle.
- Gereksiz client-side render işlemlerini azalt.
- Gereksiz API çağrılarını azalt.
- Mevcut cache ve revalidation mekanizmalarını doğru kullan.
- Finansal verilerin yanlış cache edilmesini önle.
- Büyük raporların bellek tüketimini kontrol et.
- IndexedDB işlemlerini optimize et.
- Offline katalog boyutunu kontrol et.
- Service Worker güncellemelerinde veri kaybını önle.
Teknik mimariyi gereksiz yere karmaşıklaştırma.

Mikroservis, Kubernetes, ayrı backend framework'ü veya ücretli altyapı oluşturma.

Mevcut Next.js ve PostgreSQL mimarisi yeterli olduğu sürece onu koru.

---

# 17. VERİTABANI VE MIGRATION KURALLARI
Mevcut migration geçmişini doğrula.

Her şema değişikliğinde:

1. Mevcut veritabanı yapısını incele.
2. Migration SQL'ini oluştur.
3. Veri kaybı ve kilitlenme riskini değerlendir.
4. Güncel yedek al.
5. Yedeğin bütünlüğünü doğrula.
6. Migration'ı izole veritabanında test et.
7. Mevcut verilerin korunduğunu doğrula.
8. Güvenli ve veri kaybı oluşturmayan migration'ı uygula.
9. Prisma Client'ı güncelle.
10. Migration durumunu doğrula.
Aşağıdaki işlemleri kullanma:

- prisma migrate reset
- prisma db push --force-reset
- DROP DATABASE
- Kontrolsüz DROP TABLE
- TRUNCATE
- Toplu iş verisi silme
- Mevcut migration geçmişini değiştirme
Production veritabanında test satışları, test tahsilatları veya sahte muhasebe kayıtları oluşturma.

Yıkıcı şema değişiklikleri veya mevcut iş verilerinin dönüştürülmesi gerekiyorsa güvenli alternatif oluştur. Geri dönüşü olmayan işlem gerekiyorsa ilgili aşamayı beklet ve diğer güvenli geliştirmelere devam et.

---

# 18. MASTER TEST VE DOĞRULAMA
Testleri izole ortamda gerçekleştir.

## Finansal testler

- Online nakit satış.
- Online kartlı satış.
- Online veresiye satış.
- Online çoklu ödeme.
- Akıllı ödeme dağılımı.
- Nakit para üstü.
- Satış iadesi.
- Satış iptali.
- Müşteri tahsilatı.
- Tedarikçi ödemesi.
- Satın alma.
- Satın alma iadesi.
- Fire.
- Stok sayımı.
- Kasa açılışı.
- Kasa kapanışı.
- Kasa mutabakatı.
- Muhasebe borç ve alacak eşitliği.
- Stok değerleme.
- KDV ve indirim hesaplamaları.

## Offline testler

- İnternet kesintisinde aynı POS ekranında kalma.
- Offline nakit satış.
- Offline veresiye satış.
- Offline kart ve çoklu ödeme engeli.
- Offline sayfa yenileme.
- Tarayıcı kapatma ve yeniden açma.
- Bekleyen sepetlerin korunması.
- Offline satış kuyruğunun korunması.
- İnternet geldiğinde otomatik senkronizasyon.
- Mükerrer satış engelleme.
- Belirsiz online satışların yönetimi.
- Başarısız senkronizasyon.
- Fiyat ve stok çakışmaları.
- Kullanıcı ve mağaza izolasyonu.

## Diğer testler

- Yetkisiz işlem engelleme.
- Çoklu sepet bağımsızlığı.
- Stok rezervasyonları.
- Toplu ürün aktarımı.
- Koli-adet dönüşümü.
- Son kullanma tarihi.
- Borç limitleri.
- Kampanya hesaplamaları.
- Fiyat önerileri.
- Yedekleme ve izole geri yükleme.
- Mobil arayüz.
- Açık ve koyu tema.
- Klavye erişilebilirliği.
Her geliştirme aşamasında hedefli testleri çalıştır.

Bütün aşamalar tamamlandığında kapsamlı regresyon testleri gerçekleştir.

TypeScript, ESLint, Prisma validate ve production build kontrollerini tamamla.

Başarısız testleri gizleme, silme veya sırf başarılı sonuç almak için doğrulama kapsamını zayıflatma.

Fiziksel donanım ve gerçek elektrik kesintisi gibi doğrulayamadığın senaryoları açıkça bildir.

---

# 19. UYGULAMA SIRASI
Görevi aşağıdaki sırayla gerçekleştir:

AŞAMA 0 — Mevcut proje analizi, eksiklerin belirlenmesi ve geliştirme planı.

AŞAMA 1 — MASTER OFFLINE.

AŞAMA 2 — MASTER YEDEKLEME.

AŞAMA 3 — MASTER STOK.

AŞAMA 4 — MASTER VERESİYE.

AŞAMA 5 — MASTER FİYATLANDIRMA.

AŞAMA 6 — MASTER TEDARİKÇİ VE SATIN ALMA.

AŞAMA 7 — MASTER MUHASEBE.

AŞAMA 8 — MASTER KASA VE GİDER.

AŞAMA 9 — MASTER ÜRÜN YÖNETİMİ.

AŞAMA 10 — MASTER İŞLETME VE AKILLI ASİSTAN.

AŞAMA 11 — MASTER PERSONEL VE GÜVENLİK.

AŞAMA 12 — MASTER ARAYÜZ VE PERFORMANS.

AŞAMA 13 — KAPSAMLI TEST VE FİNANSAL DOĞRULAMA.

AŞAMA 14 — DOKÜMANTASYON VE CANLI KULLANIMA HAZIRLIK.

Tek bir büyük ve kontrolsüz kod değişikliği yapma.

Her aşamayı bağımsız, test edilebilir ve geri alınabilir şekilde tamamla.

Aşamalar arasında sürekli kullanıcı onayı bekleme.

---

# 20. TOKEN, ZAMAN VE ÇALIŞMA VERİMLİLİĞİ
Gereksiz uzun analizler yapma.

Aynı dosyaları tekrar tekrar inceleme.

Aynı testleri değişiklik olmadan sürekli çalıştırma.

Mevcut çalışan özellikleri yeniden geliştirme.

Her küçük değişiklik için uzun rapor yazma.

Ancak token tasarrufu adına finansal güvenlik, veri bütünlüğü veya gerekli testlerden vazgeçme.

Proje kökünde MASTER_PROGRESS.md dosyası oluştur.

Bu dosyada:

- Tamamlanan aşamalar.
- Devam eden aşama.
- Bekleyen aşamalar.
- Alınan teknik kararlar.
- Değişen dosyalar.
- Migration durumları.
- Test sonuçları.
- Çözülmemiş sorunlar.
- Bir sonraki görev.
bilgilerini güncel tut.

Bağlam veya çalışma süresi sınırına ulaşırsan ilerlemeyi kaydet.

Sonraki oturumda aynı dosyayı okuyarak kaldığın yerden devam edebil.

Tamamlanan aşamaları tekrar baştan yapma.

---

# 21. GIT VE VERSİYON KONTROLÜ
Mevcut Git branch'ini ve çalışma alanındaki değişiklikleri koru.

Kullanıcının mevcut değişikliklerini silme veya üzerine kontrolsüz yazma.

Her tamamlanan mantıksal aşama için açıklayıcı commit oluştur.

Örnek:

- feat: complete offline recovery and synchronization
- feat: add backup and recovery management
- feat: implement advanced inventory management
- feat: improve customer credit management
- feat: add smart pricing and promotions
- feat: improve accounting reconciliation
- feat: add business intelligence dashboard
- fix: resolve financial consistency issues
.env dosyalarını, şifreleri, veritabanı yedeklerini ve kişisel bilgileri Git'e ekleme.

Kontrolsüz git add . kullanma.

Force push, hard reset veya kullanıcı değişikliklerini silebilecek Git işlemleri yapma.

GitHub'a push ve canlı deployment işlemlerini ayrı bir yayınlama adımı olarak bırak.

---

# 22. SONUÇ RAPORU VE TAMAMLANMA KRİTERLERİ
Bütün aşamalar tamamlandığında ULTIMATE_MASTER_REPORT.md oluştur.

Raporda şunlar bulunsun:

- Başlangıçtaki proje durumu.
- Tamamlanan modüller.
- Yeni özellikler.
- İyileştirilen özellikler.
- Düzeltilen hatalar.
- Kaldırılan gereksiz bileşenler.
- Veritabanı değişiklikleri.
- Uygulanan migration'lar.
- Bekleyen migration'lar.
- Yedekleme durumu.
- Test sonuçları.
- Finansal doğrulama sonuçları.
- Güvenlik denetimi.
- Performans iyileştirmeleri.
- Değiştirilen dosyalar.
- Oluşturulan Git commit'leri.
- Manuel doğrulama gerektiren özellikler.
- Bilinen sınırlamalar.
- Canlı kullanıma geçiş kontrol listesi.
Ayrıca kısa ve anlaşılır bir kullanıcı kullanım kılavuzu oluştur.

Her modülü yalnızca kodu yazıldığı için tamamlanmış kabul etme.

Tamamlanmış sayılabilmesi için ilgili işlevlerin uygulanmış, entegre edilmiş ve gerekli testlerle doğrulanmış olması gerekir.

---

# 23. NİHAİ VE KESİN HEDEF
Akıllı Bakkal; küçük ve orta ölçekli marketler için aşağıdaki özelliklere sahip profesyonel bir ERP sistemi olmalıdır:

- Hızlı satış.
- Çoklu sepet.
- Akıllı ödeme.
- Kesintilere dayanıklı offline çalışma.
- Profesyonel stok yönetimi.
- Son kullanma tarihi ve fire takibi.
- Koli ve adet yönetimi.
- Akıllı satın alma önerileri.
- Profesyonel veresiye yönetimi.
- Tedarikçi yönetimi.
- Akıllı fiyatlandırma.
- Kasa ve gider yönetimi.
- Güvenilir ön muhasebe.
- Finansal raporlama.
- Personel yönetimi.
- Otomatik yedekleme altyapısı.
- Uzaktan işletme takibi.
- Akıllı işletme önerileri.
- Modern ve kompakt arayüz.
- Veri güvenliği.
- Yüksek performans.
En önemli öncelikler:

1. Finansal doğruluk.
2. Veri kaybını önleme.
3. İşletme güvenilirliği.
4. Kullanım kolaylığı.
5. Satış hızı.
6. Sürdürülebilir kod mimarisi.
Gereksiz özellikler ve karmaşık sistemler oluşturma.

Mevcut çalışan sistemimi bozma.

Online durumda mevcut bütün özellikleri koru.

Offline durumda yalnızca nakit ve veresiye satışa izin ver.

POS cihazı eşleştirme ve offline PIN sistemlerini geri getirme.

Bu görev kapsamında güvenli ve geri alınabilir geliştirme işlemlerini önceden onaylıyorum.

Sadece plan hazırlayıp durma. Mevcut projeyi incele, eksikleri belirle ve aşama aşama uygulamaya başla. Güvenli işlemlerde tekrar onay beklemeden bütün aşamaları tamamlamaya çalış.
