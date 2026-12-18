# Offline POS yeniden açılış ve güvenlik sınırları

## Hazırlık ve günlük kullanım

1. Normal kullanıcı hesabınızla online giriş yapın.
2. Açık kasa oturumu varken satış ekranını açın. Ürün/müşteri kataloğu ve kasa bilgisi bu mağaza/kullanıcı/tarayıcı kapsamına kaydedilir. Anonim POS kabuğu ve aynı POS bileşeninin statik paketi service worker ile hazırlanır. Cihaz kaydı, PIN veya güvenlik anahtarı yoktur.
3. İnternet kesildiğinde açık ekran çalışmaya devam eder. Hazırlanmış tarayıcıda `/sales` sayfası yenilense veya tarayıcı kapatılıp açılsa da aynı POS bileşeni yüklenir. Yalnızca Nakit/Veresiye kullanılabilir.
4. Bağlantı geri geldiğinde halen süren yerel senkronizasyon ve taslak kaydı tamamlanmadan normal sayfaya geçilmez. Normal online sayfa dört ödeme yöntemini ve sunucu yetkilerini yeniden sağlar.
5. Durum alanında bekleyen/aktarılmış/hatalı kayıtlar ve son başarılı aktarım görülebilir. Yönetici kendi mevcut kullanıcı kapsamındaki hatalı satışı aynı payload ve işlem kimliğiyle yeniden doğrulatabilir; fiyat, stok, kasa ve muhasebe kontrolleri atlanmaz.

## Kullanıcı değişimi

- Online giriş/çıkış sınırı bir epoch ile tutulur. Gecikmiş eski kullanıcının katalog yanıtı yeni kullanıcının offline açılış bağlamını geri kuramaz.
- Çıkış veya kullanıcı değişiminde açık diğer sekmelerin önceki kullanıcı ekranı kilitlenir. Taslaklar, kuyruklar ve katalog kayıtları silinmez.
- Offline açılış sadece son hazırlanmış ve açıkça çıkış yapılmamış yerel kullanıcı bağlamını kullanır; kullanıcı seçimi/PIN ekranı açılmaz. Başka kullanıcının taslakları görünmez.
- Yeni imzasız offline kuyruk kayıtları, sunucuda aynı normal kullanıcı oturumu ve mağaza kapsamıyla doğrulanır. Başka kullanıcının oturumu bunları onun adına kaydedemez. Oturum süresi bitmişse veya kullanıcı yetkisi kaldırılmışsa sunucu aktarımı reddeder; kayıt kaybolmaz. İlgili kullanıcının normal online oturumu ile tekrar denenir.
- Önceden mevcut imzalı eski kuyruklara ait uyumluluk kodu farklı bir akıştır; yeni satış için zorunlu değildir ve kayıt silme işlemi yapılmaz.

## Güvenlik ve dayanıklılık

Yerel bağlam **sunucu kimlik kanıtı değildir**. İnternet yokken fiziksel tarayıcı/işletim sistemi erişimine dayanır. Uzaktan yetki iptali anlık öğrenilemez; yerel kayıtlar geliştirici araçlarıyla değiştirilemez bir güvenlik alanı değildir. Sunucu kimlik, kullanıcı/mağaza, aktiflik, kasa, fiyat/KDV, stok ve idempotency kontrollerini ayrıca yapar.

Worker yalnızca herkese açık statik POS kabuğu/JS/CSS/ikonları cache'ler. Kimlik doğrulanmış Next HTML, RSC veya kişisel API yanıtları CacheStorage'a konmaz. Kişisel katalog ve taslaklar IndexedDB'de kapsamlı anahtarlarla tutulur. Statik paket online satış server action'larını çalıştıramaz; sunucu geri geldiğinde gerçek online sayfa açılır.

Desteklenen tarayıcılarda POS içindeki “Yerel depolamayı koru” düğmesi kalıcı depolama izni ister. İzin verilmesi kullanıcı tarafından veri silinmesine, disk arızasına veya her türlü güç kaybına karşı mutlak garanti değildir. Browser depolaması temizlenirse, cihaz kaybolursa veya tarayıcı verileri tahliye ederse sunucuya hiç ulaşmamış satışlar kaybolabilir. Veri kurtarma için ayrıca yedekleme politikası gereklidir.

## Geliştirme ve doğrulama

- `npm run dev` ve `npm run build`, mevcut `PosTerminal` için statik paketi ve uygulamanın aynı Tailwind stilini derler. Yeni bir POS uygulaması/framework yoktur.
- Geliştirme sırasında POS kaynakları değişirse `npm run build:offline` yeniden çalıştırılmalıdır; Next HMR statik offline paketi derlemez.
- Service worker secure context (HTTPS veya localhost) gerektirir. Hazırlık yoksa bilgi ekranı açılır; kayıt silinmez.
- `tests/offline/cold-start.spec.ts`: gerçek kalıcı Chromium profili kapatma/yeniden açma, offline nakit/veresiye, yanıt kaybı ve otomatik tekrar, aynı URL'ye online dönüş, A/B izolasyonu ve CacheStorage sınırını test eder. Backend bu testte yerel HTTP fixture'dır; gerçek finansal doğruluk ayrı izole PostgreSQL testlerinin kapsamındadır.
- İlk testte online sayfaya erken dönüşün ağ isteğini keserek kaydı iki dakikalık stale beklemesine soktuğu görüldü. Handoff artık devam eden ortak senkronizasyon promise'ini bekler; kuyruk durumu kalıcılaşmadan sayfa terk edilmez. Test timeout'u yükseltilerek hata gizlenmedi.
