# Akıllı Bakkal — dört üretim engeli

Başlangıç: `746cd0f`. **Üretim onayı yok.** Tüm uygulama ve PostgreSQL testleri yerel/geçici ortamda. Canlı Supabase'e erişilmedi; canlı migration, reset, aktivasyon, push ve deployment yapılmadı.

| Engel | Sonuç | Kanıt / kalan iş |
|---|---|---|
| Negatif devir ve avans | **BLOCKED** | [Cari devir servisi](src/lib/accounting/party-opening.ts) ile satış, alış, tahsilat, ödeme ve iade kayıtları tek net cari bakiyeyi kullanıyor. Net eksi bakiye, gerçek sipariş avansı ile ödenmiş bir faturanın iadesinden doğan alacak/borcu ayırmıyor. İşaret bazlı 159/340 aktarımı denenmedi: özellikle iade artığı ve daha sonra tüketilen avansların terslenmesinde yanlış sınıflandırma üretir. Avans kaynağı ve mahsup payı işlem bazında ayrılmadığından negatif devir açılmadı; bu engel için kod ve geçiş testi yok. |
| Tam sunucu güvenlik matrisi | **FAIL** | [HTTP E2E](tests/e2e/workspace-access.spec.ts) oturumsuz ve geçersiz oturumda doğrudan JSON işleyicileri ile CSV dışa aktarım yollarını kontrol ediyor. Üç rolün geçerli oturumları ve hatalı POST girdileri de sınandı. [Envanter](RELEASE_ACCESS_INVENTORY.md) daha önce listelenmeyen NextAuth GET/POST takma adlarını içeriyor. 67 Server Action'ın tüm kombinasyonları doğrulanmadı; harici sağlayıcıya geçerli istek gönderilmedi. |
| Tarayıcı performansı | **FAIL** | [POS](src/app/(workspace)/sales/pos-terminal.tsx) liste, sepet ve barkod için katalog başına bir kez indeks oluşturuyor. Önceden kategori başına bütün liste tekrar filtreleniyor, barkod ve sepet tekrar tekrar doğrusal aranıyordu. [Playwright](tests/e2e/performance-browser.spec.ts) tıklama dispatch, tıklamadan sonuç, HTTP ilk bayt, istek özeti ve test makinesi/runner tüketimini ayrı logluyor. React profiler, hydration, sürücü havuzu ve revalidation süreleri ayrı ölçülmedi. |
| Eşzamanlı iade ve offline | **FAIL** | [İade işlemi](src/app/(workspace)/sales/actions.ts) artık görüntülenen iade sürümünü atomik olarak karşılaştırıyor. Aynı kısmi form, kalan miktar yeterli olsa bile yalnız bir kez işlenir; yeni sürümle bilinçli ikinci iade mümkündür. [PostgreSQL](tests/integration/commerce.integration.test.ts) gerçek stok/cari/fiş etkisini kontrol ediyor. On bağımsız tarayıcı profilinde offline kapanma, yeniden açılma ve ağ kesintisi kombinasyonunun tamamı henüz doğrulanmadı. |

## 159/340 değerlendirmesi

[GİB, Tekdüzen Hesap Planı — 159](https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2F2025%2F213_Teblig1MS_Ek5.pdf#page=32) stok siparişlerine ilişkin verilen avansı; [340](https://cdn.gib.gov.tr/api/gibportal-file/file/getFile?objectKey=MEVZUAT_TEBLIGLER%2F2025%2F213_Teblig1MS_Ek5.pdf#page=48) gelecekteki satış teslimlerine ilişkin tahsil edilen sipariş avansını kapsar. İki hesap da genel amaçlı negatif cari hesabı değildir. Uygulanabilir çözüm, sipariş avansını ve iade kaynaklı alacak/borcu ayrı izleyip satış/alışın hangi tutarı mahsup ettiğini kaydetmek; ters fişte orijinal mahsup payını esas almaktır. Dönem kilidi veya geçmiş kayıtların değişmezliği gevşetilmedi.

Gerçek donanım ve canlı yedekleme/uyarı koşulları ayrı [manuel kabul listesinde](MANUAL_ACCEPTANCE_CHECKLIST.md); açık yazılım maddelerinin yerine manuel kabul konulmadı.

## 20.000 ürün: önce ve sonra

Milisaniye, P50 / P95 / P99, en yakın sıra yöntemi. Tarayıcıda her seviyede bir dalga: tek kazanan nakit satış ve beklenen stok retleri dahil; bu nedenle P95/P99 çoğu seviyede en yavaş örnektir. Doğrudan action ayrı ölçümdür; tarayıcı süresinden çıkarılarak tek bir bileşene atfedilemez.

| Kasa | Tarayıcı önce | Tarayıcı sonra | Action önce | Action sonra |
|---:|---|---|---|---|
| 1 | 1501 / 1501 / 1501 | 1418 / 1418 / 1418 | 10,17 / 14,43 / 14,43 | 19,06 / 26,70 / 26,70 |
| 2 | 1508 / 4008 / 4008 | 2290 / 5930 / 5930 | 11,62 / 23,95 / 26,15 | 21,27 / 35,17 / 38,25 |
| 5 | 1843 / 5037 / 5037 | 3792 / 5702 / 5702 | 17,08 / 23,64 / 26,44 | 23,60 / 66,68 / 77,55 |
| 10 | 4614 / 10759 / 10759 | 5086 / 13142 / 13142 | 24,98 / 39,61 / 57,16 | 32,36 / 49,77 / 56,06 |

Önceki değerlerin kaynağı [önceki engel denetimi](PRODUCTION_BLOCKER_REPORT.md). Bu koşuda 10 kasa hedefi sağlanmadı. 3 tek-kasa örneğinde barkoddan sepete 169/174/201 ms, ürün adı arama 112/152/173 ms, satış sonucuna ulaşma 358/440/865 ms ölçüldü (sıralı örnekler). Tek-kasa örnekleri hedeflerin altında, fakat 3 örnekle üretim P95'i doğrulanamaz.

10 kasa dalgası: ilk bayt P50/P95/P99 **8,87 / 217,78 / 217,78 ms**; Playwright komutundan gerçek tıklama 77–205 ms; tıklamadan gözlenen sonuca 1,13–13,05 saniye. Makine CPU sayaçları yaklaşık %61 kullanım gösterdi. 31,1 GiB RAM'in boş kısmı 7,95'ten 7,55 GiB'a indi. Playwright Node sürecinin RSS'i yaklaşık 264 MiB ve toplam CPU zamanı 3,83 s; Chromium alt süreçleri bu RSS'e dahil değil. En yavaş istemcide ilk bayt 6,7 ms, gözlenen sonuç 13,05 s; yalnızca SQL/ilk bayt bu farkı açıklamıyor. Kod yolu sunucu çağrısı öncesi draft ve checkout kilidi, sonrasında IndexedDB yazımı, durum güncellemesi ve başarılı satışta katalog yenilemeyi içeriyor. Ölçüm, tek bir adımı kök neden olarak doğrulamadı. Test koşuları aynı makinede ve farklı yük altında; daha yavaş son değerler saklanmadı veya kod etkisi olarak sunulmadı.

## Yarış ve regresyon kanıtı

- Tam iade: aynı veresiye satışa on ayrı Chromium bağlamından gönderimde bir iade, bir dengeli fiş, sıfır kasa hareketi, cari sıfır ve birim stok geri geldi. Kısmi iade: doğrudan PostgreSQL entegrasyonunda eşzamanlı aynı sürümden bir başarı; eski formun tekrarına ret; güncel formla kalan iki birimin meşru iadesi.
- On offline cihaz kimliğinin doğrudan HTTP işleyicisine eşzamanlı gönderiminde bir kabul, dokuz açık stok çakışması; kabul edilen işlemin tekrarında aynı satış kimliği ve tek stok/kasa/fiş. Bunlar on gerçek tarayıcı restart senaryosu değildir. Desteklenen tek-profil Chromium kapanma/açılma ve kopan gönderim yanıtı provası ayrıca geçti.
- 39 birim, 67 PostgreSQL entegrasyon, 1 migration uyumluluk, 6 işlevsel/görsel E2E, 2 büyük veri Playwright ve 16 offline Chromium geçti; emekli WebAuthn/PIN senaryosu atlandı. 430 görünüm kontrolü ve 172 axe taraması geçti.
- TypeScript, Prisma validation ve production build geçti. ESLint ilk çalışmada Playwright'ın yazıp kaldırdığı geçici izi okumaya çalışarak hata verdi; yalnız üretilen `test-results/` hariç yeniden çalıştırmada hata/uyarı yok. İzole şifreli restore 48 public tablo ve 30 günlük rotasyon geçti.
- `a001ffd`: doğrudan HTTP sınırları. `8f42653`: katalog indeksleri. `df0a662`: iade sürüm koruması ve gerçek kasa yarışı.
