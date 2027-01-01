# Kontrollü işletme davetleri (Türkiye)

Alan adı ve doğrulanmış otomatik e-posta göndericisi hazır değilken platform yöneticisi, yeni işletmeleri kontrollü biçimde davet edebilir. Ücretsiz erişim politikası değişmez; davet otomatik paket, abonelik, ödeme veya gerçek satış oluşturmaz.

1. Ayrı MFA korumalı Super Admin oturumu ile `/platform/invitations` bölümünü aç.
2. Yeni işletmenin adını, işletme sahibinin adını ve doğru e-posta adresini gir. Yeni bir bağımsız işletme ve pasif, doğrulanmamış OWNER hazırlanır.
3. Tek sefer gösterilen 24 saatlik bağlantıyı kopyala. **Yalnız davet edilen kişinin belirtilen e-posta kutusuna özel e-posta olarak gönder.** Grup, ortak mesaj, ekran görüntüsü veya başka kanal kullanma; bağlantı bir erişim sırrıdır.
4. Alıcı bağlantıyı açar, aynı e-posta adresini girer ve 10+ karakterli (en fazla 72 UTF-8 bayt) kendi parolasını belirler. Başarılı tek kullanım hesabı etkinleştirir, bağlantıları tüketir ve girişe yönlendirir.
5. Kaybolan/süresi dolan bağlantıyı aynı bekleyen davette yenile veya iptal et. Eski bağlantı geçersiz olur. İptal bir hesap/işletme silme işlemi değildir; kayıt ve e-posta rezervasyonu korunur.

E-posta sahipliği manuel olarak bağlantının **doğru posta kutusuna** özel teslimine dayanır; sistem otomatik teslimat veya posta kutusu sahipliğini bağımsız kontrol etmez. Davet, mevcut doğrulanmış veya doğrulanmamış hesabı dönüştürmez, parolasını değiştirmez, kimseyi mevcut mağazaya eklemez. Daha önce başarısız self-servis kayıtla ayrılmış adresler yeni davetle yeniden kullanılamaz. Ayrı "Yarım kalan normal kayıt" formu yalnız aktif, doğrulanmamış OWNER için mevcut doğrulama bağlantısı üretir; aynı posta kutusuna özel gönderilir, asıl kayıt parolası gerekir. Önceki geçerli bağlantılar korunur, manüel üretim beş geçerli bağlantı varken durur; otomatik yeniden gönderim ayrı hız sınırına tabidir; hesap durumu, parolası ve mağaza değiştirilmez. Otomatik kayıt, yeniden doğrulama bağlantısı ve şifre sıfırlama için doğrulanmış Resend alan adı hâlâ gerekir. Destek e-postası `SAAS_SUPPORT_EMAIL` ile ayrıca yapılandırılabilir; doğrulanmış gerçek iletişim adresi yoksa sitede gösterilmez.

## Teknik sınır

- Yeni migration yok. Mevcut EmailVerificationToken tablosunda `owner-invite:v1:` önekli SHA-256, ordinary doğrulama ve reset tokenlarından ayrı. Ham bağlantı DB/audit/log'a yazılmaz; URL fragment kullanır.
- Davet oluşturma, yenileme, iptal ayrı platform oturumu, origin kontrolü, tekrar anahtarı, kilitlenmiş yönetici/oturum ve platform audit kaydı gerektirir.
- Aktivasyon, yalnız platform tarafından ilk kez oluşturulmuş pasif/doğrulanmamış OWNER (authVersion 0) + doğru token + bekleyen adresle, aynı User satırı kilidi altında yapılır. Parola alıcı tarafından seçilir; aktivasyon sırasında authVersion artırılır ve tüm ilgili doğrulama/sıfırlama tokenları silinir. Kullanıcı işlemi mağaza audit kaydına girer.
- Yeni hesap/mağaza açma dışında mevcut kullanıcı, müşteri veya finans kayıtları değiştirilmez. Eski hesaplarda doğrulama ve şifre sıfırlama sınırları korunur; reset ayrıca pasif hesapları sunucu tarafında reddeder.
- Eski davet kayıtları saklanır; hiç etkinleşmemiş ve yanlış girilmiş e-posta için otomatik silme veya adres değiştirme yok. Üretim APP_URL canonical HTTPS olmalıdır. Super Admin MFA ve ayrı origin ayarı mevcut güvenlik politikasına göre çalışmalı.

## Doğrulama

PostgreSQL entegrasyonu isim alanını, mevcut hesap korumasını, aktif olmadan giriş ve reset engelini, denetim kayıtlarını, iptal/yenileme ve eşzamanlı tek kullanımı; SaaS browser senaryosu ayrı MFA oturumunu, formu, mobil görünümü ve alıcının girişini kapsar. Gerçek e-posta gönderilmez. Yalnız sentetik kullanıcılarla izole DB'de çalıştırılır.

Kamuya açık tanıtım, kayıt, doğrulama isteği ve yardım sayfaları otomatik e-posta hizmeti kapalıyken gerçek durumu gösterir. `SAAS_SUPPORT_EMAIL` açıkça ayarlanırsa ziyaretçi kendi e-posta uygulamasıyla yeni işletme veya önceki kayıt doğrulaması için ayrı talep gönderebilir. Gönderim otomatik değildir; adres tanımlanmamışsa sahte iletişim bilgisi gösterilmez. Sıfırlama sayfasında çalışmayan form gizlenir; parola ve bağlantı paylaşılmaması hatırlatılır.
