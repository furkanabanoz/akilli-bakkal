# Güvenlik denetimi — 19 Aralık 2026

| Alan | Doğrulama |
|---|---|
| Workspace roller | İzole Chromium'da OWNER, MANAGER ve CASHIER ile doğrudan Personel, Yedekler, Muhasebe, Raporlar ve POS URL'lerine gidildi. Beklenen izinler ve reddedilen yönlendirmeler doğrulandı. |
| Katalog API | Oturumsuz istek 401; üç rolün de kataloğu iki mağazalı fikstürde yalnızca kendi mağazasını içerdi. |
| PostgreSQL | Önceki katalog kontrolünde 48 public tabloda RLS etkin. Bu turda `BEGIN READ ONLY` altında `anon` ve `authenticated` ile satış, müşteri ve fiş verilerini içeren birleşik sorgu her iki rolde 42501 ile reddedildi. Bu sonuç etkili erişim reddidir; reddin tek başına RLS mi, tablo yetkisi mi olduğunu ayrıştırmaz. |
| Server Action ve senkronizasyon | Gerçek PostgreSQL entegrasyonu, mevcut satış/alış/iade, rol ve mağaza sınırı senaryolarıyla 61 test geçti. Offline Chromium 16 test geçti; kapsam, kuyruk ve yeniden açılış kontrolleri dahil. |

Bu bir tam saldırı testi değildir. Tüm URL/API/Server Action kombinasyonları ve tüm RLS tabloları kimliği doğrulanmış kullanıcı bazında sınanmadı. Fiziksel cihaz ayrımı ve kapsamlı rol matrisi açık. Canlıya yazılmadı.
