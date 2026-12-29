# Türkiye SaaS — müşteri abonelik merkezi ve ticari tanıtım

## Kullanım

- `/tanitim` giriş gerektirmeyen ürün tanıtım sayfasıdır. `#paketler` bölümü yalnızca etkin paketlerin, her aylık/yıllık dönem için en yüksek fiyat sürümünü gösterir. Veritabanına ulaşılamıyorsa fiyat gösterilmez; yayınlanmış paket yoksa boş durum görünür. Ürün özellikleri, paket sözleşmesindeki modül haklarından ayrı açıklanır. Ücretsiz deneme veya ücretli paket kendiliğinden başlamaz.
- `/subscription` yalnızca doğrulanmış OWNER rolü tarafından kullanılabilir. Mağaza kapsamı sunucuda oturumdan türetilir; herhangi bir URL parametresi başka mağazayı seçemez. Mevcut sözleşme fiyatı, sürüm, erişim kararı ve bitiş saatleri Türkiye saat diliminde gösterilir. Önceki sürüm mağazaları ile yeni, henüz ticari kaydı olmayan mağazalar farklı mesaj alır.
- Doğrulanan platform abonelik ödemeleri 25'li sayfalarda, ödeme zamanı ve kapsadığı dönem ile görünür. Ters kayıt ile düzeltilen ödeme ayrı durum alır; banka referansı, platform yöneticisi kimliği, düzeltme gerekçesi, oturum ve kimlik bilgileri müşteri sayfasına seçilmez. Abonelik ödemesi mağazanın kendi muhasebe hareketi değildir; bu ekran vergi faturası üretmez.
- Yenileme/paket değişimi/iptal müşteri tarafından self-service finansal işlem olarak yapılmaz. Yapılandırılmış destek e-postasıyla talep iletilebilir; platform yönetimi ödeme kanıtını doğrular. Bu sürüm kart verisi, otomatik çekim ve banka transferi başlatma formu içermez.

## İsteğe bağlı, sunucu tarafı yapılandırma

| Değişken | Anlamı |
| --- | --- |
| `SAAS_SUPPORT_EMAIL` | Platformun yayınlamayı seçtiği destek/satış e-posta adresi; boşsa bağlantı gösterilmez. |
| `SAAS_BANK_IBAN` | Operatörce doğrulanmış Türkiye IBAN'ı; biçim ve mod-97 kontrolü yapılır. Kontrol alıcı sahipliğini kanıtlamaz. |
| `SAAS_BANK_BENEFICIARY` | Operatörce doğrulanmış alıcı adı. |
| `SAAS_BANK_ACCOUNT_NAMESPACE` | Super Admin makbuz kaydında kullanılan sabit ve doğrulanmış banka hesabı etiketi. |
| `SAAS_ENFORCE_SUBSCRIPTIONS` | Yalnız açıkça `true` ise çevrimiçi abonelik denetimi etkin durumu gösterilir. Varsayılan kapalıdır. |

Banka bilgileri ancak geçerli destek e-postası, TR IBAN, alıcı, sabit banka hesabı etiketi ve pozitif tutarlı kayıtlı abonelik birlikte mevcutsa OWNER'a sunulur. Kamuya açık sayfaya banka bilgileri aktarılmaz. Kullanıcı göreceği bilgilerle doğrudan ödeme yapmaya yönlendirilmez; güncel tutar ve referansın doğrulanması gerekir. Değişkenlerin üretim değeri bu geliştirmede belirlenmedi.

## Doğrulama

`tests/unit/saas-customer-portal.test.ts` yetki kontrol sırası, mağaza kapsamı, veri seçimi, yayınlanan fiyat sorgusu ve biçim/konfigürasyon doğrulamasını kapsar. `tests/e2e/saas-customer-portal.spec.ts`, fiziksel olarak doğrulanmış atılabilir PostgreSQL için gerçek katalog, ödeme ve rol fikstürleriyle 320/390/768/1440 piksel tarayıcı kabulü, mobil/koyu görünüm ve mağaza izolasyonunu sınar. Append-only geçmiş fikstürleri geçici küme kapatılınca silinir; canlı veritabanına karşı çalıştırılamaz. Native PostgreSQL/Chromium koşusu yapılmadan bu tarayıcı kapısı geçti sayılmaz.

Ticari satıştan önce destek adresi, banka hesap sahipliği, fiyatların vergi dahil/hariç niteliği, mevzuata uygun sözleşme/mesafeli satış/kişisel veri metinleri, e-posta teslimi ve hosted pilot kabulü işletme tarafından doğrulanmalıdır. Yasal metin veya fiyat tahmini uydurulmamıştır.
