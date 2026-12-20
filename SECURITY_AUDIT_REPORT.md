# Güvenlik denetimi — 19 Aralık 2026

## Master 02 — sunucu denetimi

[Güncel bulgular, test matrisi ve açık kombinasyonlar](MASTER02_SECURITY_AUDIT_REPORT.md). Envanter kaynak kodundan doğrulanıyor; tam üretim güvenlik kabulü verilmedi.

## 20 Aralık — cari devir

Yeni yazma akışı etkin ve doğrulanmış OWNER oturumuna, mağaza kapsamına ve PREPARING durumuna bağlıdır. PostgreSQL testinde MANAGER/CASHIER, mağaza dışı cari ve eski önizleme reddedildi; pasif hesapla toplu yazma atomik olarak geri alındı. Dosya boyutu, satır sınırı, izinli tür, ondalık biçim ve mükerrer satır sunucuda doğrulanıyor. Bu doğrulama önceki API/rol testlerini tamamlar, tüm girdi ve yetki kombinasyonlarının dinamik denetiminin yerini tutmaz.

## v1.0 aktivasyon turu

- Üç rol için 36 çalışma alanı yolu (33 ekran + 3 emekli yönlendirme) açıldı. Ekstre, mizan, defter ve sayım CSV uçlarının izin/ret davranışı; başka mağazadaki ürün, müşteri ve tedarikçinin görünmemesi; POS sağlık, müşteri/ürün/alış araması ve çevrimdışı katalog kontrolleri geçti. Next.js akışlı 404 ekranı salt HTTP durumuyla değil, tarayıcıda gözlenen sonuçla doğrulandı.
- Mağazası değiştirilmiş kullanıcıya eski JWT ile katalog verilmesi engellendi. POS ilk yüklemesindeki ilişkili kategori, barkod ve stok verileri de mağaza kapsamına alındı.
- Statik kaynak envanterinde 65 dışa aktarılan Server Action bulundu. 60'ında doğrudan oturum veya rol koruması, diğer beşinde halka açık kayıt/parola doğrulama akışı görüldü. Bu envanter, her girdinin ve her rol kombinasyonunun dinamik testi değildir. Aktivasyon için MANAGER/CASHIER reddi doğrudan gerçek action ile geçti.
- 16 desteklenen offline Chromium testi ve reset/yeniden giriş sonrası eski kasa kimliği reddi geçti. Emekli WebAuthn/PIN onboarding tarayıcı senaryosu açıkça atlandı; desteklenen offline akış yeniden eklenmedi veya genişletilmedi.

Harici barkod servislerinin canlı erişimi, her Server Action/API'nin her rol ve hata kombinasyonu, gerçek cihaz/RLS kullanıcı matrisi bu turda tamamlanmadı.

**20 Aralık:** Ürün aramasında mağaza+barkod tekil anahtarı kullanılıyor; tarayıcı testinde OWNER/MANAGER kendi barkodunu buldu, diğer mağaza barkodunda boş sonuç aldı, CASHIER 403 aldı. İzole reset testinde kapsam dışı FK reddi, hedef dışı mağazanın korunması, eski oturumda 401 ve güncel oturumla eski kasa kimliğinde 409 doğrulandı. Mevcut canlı ticari kayıtlar test verisidir. Canlı reset yapılmadı.

| Alan | Doğrulama |
|---|---|
| Workspace roller | İzole Chromium'da OWNER, MANAGER ve CASHIER ile doğrudan Personel, Yedekler, Muhasebe, Raporlar ve POS URL'lerine gidildi. Beklenen izinler ve reddedilen yönlendirmeler doğrulandı. |
| Katalog API | Oturumsuz istek 401; üç rolün de kataloğu iki mağazalı fikstürde yalnızca kendi mağazasını içerdi. |
| PostgreSQL | Önceki katalog kontrolünde 48 public tabloda RLS etkin. Bu turda `BEGIN READ ONLY` altında `anon` ve `authenticated` ile satış, müşteri ve fiş verilerini içeren birleşik sorgu her iki rolde 42501 ile reddedildi. Bu sonuç etkili erişim reddidir; reddin tek başına RLS mi, tablo yetkisi mi olduğunu ayrıştırmaz. |
| Server Action ve senkronizasyon | Gerçek PostgreSQL entegrasyonu, mevcut satış/alış/iade, rol ve mağaza sınırı senaryolarıyla 61 test geçti. Offline Chromium 16 test geçti; kapsam, kuyruk ve yeniden açılış kontrolleri dahil. |

Bu bir tam saldırı testi değildir. Tüm URL/API/Server Action kombinasyonları ve tüm RLS tabloları kimliği doğrulanmış kullanıcı bazında sınanmadı. Fiziksel cihaz ayrımı ve kapsamlı rol matrisi açık. Canlıya yazılmadı.
