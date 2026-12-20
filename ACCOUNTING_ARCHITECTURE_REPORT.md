# Akıllı Bakkal — cari pozisyon ve mahsup mimarisi

Başlangıç: `f0e23bf`. Canlı Supabase'e erişilmedi. Canlı migration, reset, aktivasyon, push ve deployment yapılmadı.

## Veri modeli ve kayıt düzeni

Ticari bakiye ve ters yöndeki pozisyon aynı rakam değildir. 120 ve 320 mevcut cari hareketlerle mutabık kalır. [Pozisyon kaydı ve hareketleri](prisma/schema.prisma) mağaza, cari, sınıf, dayanak, tutar ve belge bağlantısını ayrı saklar. Açık bakiye ilk kayıt eksi geçerli mahsup/kapamalardır. Tersleme eski hareketi veya yevmiyeyi silmez; karşı yönlü yeni hareket ve yeni fiş oluşturur.

- **Sipariş avansı**: müşteri 340, tedarikçi 159. Bu eşleştirme belgeli kısa vadeli sipariş avansları içindir: [GİB — 159](https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2F2025%2F213_Teblig1MS_Ek5.pdf#page=32), [GİB — 340](https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2F2025%2F213_Teblig1MS_Ek5.pdf#page=48).
- **Fazla tahsilat/ödeme ve iade**: ayrı pozisyon sınıfları, 329/127 ticari kontrol hesapları. Karşı tarafın yeni teslimat taahhüdü olmayan kredi bakiyesi 159/340'a otomatik sınıflandırılmaz. Bu kontrol hesaplarının ve 500 açılış karşılığının işletmenin onaylı hesap planıyla uyumunu mali müşavir doğrulamalı.
- **Negatif açılış**: hazırlıkta OWNER, belgeye bakarak sınıf seçer. Yeni ters yönlü pozisyon 500 karşılığında yazılır; normal cari borcu değiştirilmez. Önceki sürümden gelen negatif kayıtlar taşınmaz. Aktif mağazada OWNER ancak belge referansı girip eski cari hareket toplamı ile kontrol hesabı mutabıkken güncel tarihli sınıflandırma fişi oluşturabilir.
- **Satış/alış**: mevcut muhasebeleştirilmiş, aynı cariye ait belgeye açık pozisyondan kısmi/tam mahsup. Tutar pozisyon, belge ve toplam ticari bakiye sınırlarının üçünü de geçemez. Belgeye atanmamış sonraki ödemeler varsa belgeye düşen pay varsayılmaz. Mevcut müşteri/toptancı ödeme ekranları belgeyi isteğe bağlı bağlar.
- **Tahsilat/ödeme**: sipariş avansı ve fazla kısım kasa veya banka karşılığında ayrı belgeyle kaydedilir. Fazla kayıt öncesi mevcut ticari alacak/borç, normal ödeme akışında kapatılır. Bu iki adım tek düğmeyle otomatik bölünmez.
- **İade/iptal**: ACTIVE mağazada yeni iadenin oluşturduğu negatif kısım, kaynak iade kimliğiyle 127/329'a ayrılır; eski negatif bölüm değişmez. Belgede açık mahsup varsa iade önce o mahsubun terslenmesini ister. Nakit veya banka ile pozisyonu kısmen/tamamen kapatmak ve kapamayı terslemek mümkündür. Normal satış ve alışın stok ve KDV fişleri değiştirilmedi.

| Örnek işlem | Borç | Alacak |
|---|---|---|
| 18 TL müşteri sipariş avansı, nakit | 100 · 18 | 340 · 18 |
| 7 TL tedarikçi sipariş avansı, banka | 159 · 7 | 102 · 7 |
| 5 TL satış belgesi mahsubu | 340 · 5 | 120 · 5 |
| 7 TL alış belgesi mahsubu | 320 · 7 | 159 · 7 |
| Bu alış mahsubunun ters kaydı | 159 · 7 | 320 · 7 |
| Müşteriye 2,50 TL iade borcunun kasadan ödenmesi | 329 · 2,50 | 100 · 2,50 |
| Eski negatif müşteri bakiyesinin belgeli iade borcu olarak sınıflandırılması | 120 | 329 |

## Yetki ve bütünlük

[Servis](src/lib/accounting/party-positions.ts) aynı mağazanın finansal transaction kilidini kullanır, aktif doğrulanmış rolü tekrar denetler ve mağaza kapsamını bütün sorgularda taşır. Oluşturma anahtarı mağaza bazında, işlem anahtarı pozisyon bazında tekildir; ters işlem kaynak hareketi başına tekildir. Kasa, cari, pozisyon ve yevmiye tek transaction içindedir. Yevmiye katmanı kapalı dönem kuralını uygular; ters kayıt geriye tarihlenmez. [Mutabakat](src/lib/accounting/reconciliation.ts) dört pozisyon hesabını bağımsız kontrol eder ve fark varsa muhasebe aktivasyonu geçmez.

## Migration ve geri dönüş

[Migration](prisma/migrations/20261220020000_party_positions/migration.sql) iki tablo, RLS ve cari işlem türü ekler. Veri taşıma, hesap bakiyesi düzeltme, güncelleme veya silme içermez. Üretim işlemi ancak ayrı onayla: yazmalar durdurulur, şifreli yedek başka hedefte doğrulanır, şema ve RLS kontrol edilir, bekleyen eski negatif bakiyeler belge bazında incelenir; mizan, büyük defter ve dört kontrol hesabı doğrulanmadan yazmalar açılmaz.

Yeni kayıt yoksa geri dönülmeden önce eski istemcinin ek şema ile uyumu izole ortamda doğrulanır. `OFFSET` veya pozisyon kaydı oluştuktan sonra bu değeri tanımayan eski istemciye doğrudan dönülmez; şemayı ve fişleri koruyan uyumlu uygulamayla ileri düzeltme veya onaylı, ayrıca mutabık kılınmış bağımsız yedek dönüşü gerekir. Tablo/enum sökümü ve finansal hareket silme önerilmez.

## Kapsam sınırları

Sipariş referansı operatör tarafından belgelenir; dış sipariş/e-fatura ve bankadan doğrulama bu işlemde otomatik yapılmaz. Uzun vadeli avans, döviz, enflasyon düzeltmesi ve özel vergi uygulamalarına otomatik hesap seçilmez. 127/329 alt hesapları, açılış karşılığı, mahsup yetkisi ve örnek belgeler kurumun mali müşaviriyle kabul edilmeli. Genel üretim onayı verilmedi.

## Doğrulama

- İzole PostgreSQL entegrasyonu **69 geçti**. Yeni senaryo; eşzamanlı aynı avans ve tahsilat/ödeme isteğinin tek kaydı, ayrı mağaza/rol reddi, 5 + 13 TL satış ve 7 TL alış mahsubu, belgeye bağlı tahsilat/ödeme, iade öncesi mahsup kilidi, 329 ve 127 iade pozisyonları, 2,50 TL nakit kapatma/tersleme, kapanmış dönemde atomik ret, stok-maliyet, kasa/banka, cari ve dört kontrol hesabı mutabakatı, CSV mizan ve büyük defter kontrollerini kapsar. İkinci senaryo 127/329 negatif açılışlarını kasa hareketi oluşturmadan doğrular.
- **44 migration** izole ortamda doğrulandı; migration uyumluluk testi geçti. Şifreli arşivden **50 public tablo** geri yüklendi, 49 iş tablosunun satırları korundu; 30 günlük rotasyon geçti.
- **6 işlevsel E2E** geçti, emekli WebAuthn/PIN senaryosu atlandı. Yeni tarayıcı adımı, operatörün banka avansı oluşturup 102 borç / 340 alacak fişi yazdığını doğruladı.
- **39 birim**, **16 offline** testi; TypeScript, ESLint, Prisma validation ve production build geçti. Performans çalışması ve genel güvenlik denetimi bu oturumun kapsamına alınmadı.
