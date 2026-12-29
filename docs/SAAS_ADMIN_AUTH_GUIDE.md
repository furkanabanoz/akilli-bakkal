# Super Admin güvenli erişim — işletim rehberi

Platform yönetimi işletme (OWNER/MANAGER/CASHIER) girişinden ayrıdır. Yerel platform kimliği `LOCAL_PLATFORM_V1`, parola + TOTP, ayrı revocable sunucu oturumu ve her istek için aktif yönetici üyeliği kontrolü ile çalışır. Mevcut işletme kullanıcıları bu role otomatik yükselmez. Dış OAuth/OIDC sağlayıcısı seçilmedi; ayrı yerel kimlik, bu sürümde üçüncü taraf ücretli hizmet gerektirmez.

## Etkinleştirme (yayın onayından sonra)

- Platform migration/backup ve izolasyon gate'lerini tamamlamadan gerçek ortamda uygulamayın.
- `SAAS_PLATFORM_ENABLED` yoksa veya `true` değilse yönetici erişimi kapalıdır.
- `SAAS_PLATFORM_ORIGIN`: tam canonical origin (`https://...`, sondaki slash/path yok). Production yalnız HTTPS; geliştirme için açıkça localhost HTTP kullanılabilir. Server Action `Origin` tam eşleşmelidir. Vercel preview alan adını production platform ortam değişkenleriyle etkinleştirmeyin.
- `SAAS_PLATFORM_MFA_KEY`: CSPRNG ile üretilmiş 32 baytın canonical Base64 değeri (`openssl rand -base64 32`); secret store'a koyun, Git'e/loglara yazmayın. Ayrı, erişimi kısıtlı yedek gerektirir. Anahtar kaybında mevcut TOTP verisi açılamaz; operatör kontrollü yeniden enrollment gerekir. Anahtar döndürme otomatik yapılmaz.
- Platform URL'si `/platform/login`; çıkış işlemi yalnız CSRF korumalı POST Server Action. Oturum 30 dakika sabit ömürlü, HTTPS'te Secure, HttpOnly, SameSite=Strict, `/platform` path; her okuma/yazmada yeniden DB üyelik kontrolü. Platform mutation için exact origin kontrolüne ek olarak Next CSRF koruması vardır.
- 15 dakikada kimlik başına en fazla 8, tüm platform girişlerinde en fazla 60 geçerli şekilli deneme; çoklu instance için ortak DB atomik sayaç. Bilinmeyen kimlik ve yanlış parola aynı genel hata mesajı; MFA kodu tekrar kullanılamaz. Global sınır, kötü niyetli dağıtılmış giriş denemelerinde geçici erişim engeli oluşturabilir; üretim operasyonu için gateway DDoS/izleme ve ayrı yönetim origin'i önerilir.

## İlk yönetici ve erişim iptali

Provisioning komutu sadece yetkili operatörün özel, interaktif terminalinde çalışır. CI, chat çıktısı veya shell history'ye parola/TOTP/DB URL yazmayın. Web kayıt/rol yükseltme yolu yoktur. Bir kez kullanımlık parola/secret'i güvenli şekilde gizli ortam değişkeni olarak besleyin; komut satırı argümanı yapmayın. Provisioning URL'si `SAAS_PLATFORM_PROVISION_DATABASE_URL` ile açıkça seçilir, normal `DATABASE_URL`/`DIRECT_URL` kullanılmaz. Canlı DB'ye erişim yalnız açıkça onaylanmış operasyonla yapılmalıdır.

1. `pnpm exec tsx scripts/provision-saas-admin.ts generate-totp-secret` — sadece özel terminalde; çıkan anahtarı doğrulama uygulamasına manuel ekleyin (TOTP, SHA1, 6 hane, 30 saniye). Terminal scrollback temizliği ve ekran mahremiyeti operatöre aittir.
2. Gizli değişkenleri hazırlayın: `SAAS_PLATFORM_ADMIN_SUBJECT` (ASCII kullanıcı kimliği, küçük harf), `SAAS_PLATFORM_ADMIN_PASSWORD` (en az 16 karakter, uzun rastgele parola), `SAAS_PLATFORM_ADMIN_TOTP_SECRET`, `SAAS_PLATFORM_ADMIN_TOTP_CODE` (uygulamadaki güncel kod), mevcut `SAAS_PLATFORM_MFA_KEY`, `SAAS_PLATFORM_PROVISION_DATABASE_URL`. `SAAS_PLATFORM_PROVISION_CONFIRM` değeri `create:<tam-kimlik>` olmalıdır.
3. `pnpm exec tsx scripts/provision-saas-admin.ts create` — mevcut kimliği overwrite etmez. Enrollment için kullanılan TOTP kodu tüketilir, yeni kod bekleyin. Sadece doğru parola/TOTP ile oturum açılır.
4. Parola/MFA değişikliğinde yeni enrollment ile `rotate:<tam-kimlik>` doğrulamasını verip `... rotate` çalıştırın. Eski oturumları atomik iptal eder. Yeniden aktivasyon da yeni sırlarla rotate gerektirir.
5. Erişimi iptal etmek için `disable:<tam-kimlik>`, kimlik ve açık DB hedefi ile `... disable`. Yönetici pasif olur ve oturumları atomik silinir. Hiçbir işletme kaydı değişmez.
6. İşlemden sonra geçici sırları ortamdan kaldırın. CLI audit kaydında actorId işlem yapılan yerel yönetici kimliğini gösterir; gerçek operatör yetkisi ayrıca altyapı erişim/audit kaydı ile izlenmelidir.

TOTP sırrı AES-256-GCM (kimlik bağlamlı AAD, rastgele nonce) ile; parola scrypt (N=32768, r=8, p=1, rastgele salt); oturum anahtarı yalnız SHA256 hash olarak saklanır. TOTP kimlik doğrulamaları eşzamanlı tekrar kullanımına karşı tek DB koşullu yazmayla korunur. Başarılı oturum oluşturma/çıkış audit kayıtları işlemle birlikte yazılır.

Canlı yönetici henüz provision edilmedi. Platformun production yapılandırması, izolasyon ve operasyonel gizli anahtar saklama adımları ayrıca yetkili işletim işidir; bu belge otomatik production değişikliği yapmaz.
