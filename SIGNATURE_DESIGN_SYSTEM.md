# Akıllı Bakkal — Signature tasarım sistemi

Kaynak: [Tema tokenları](./src/app/globals.css) ve [uygulama kabuğu](./src/components/app-shell.tsx).

- **Renk:** Sayfa için `background/foreground`, yüzey için `card/card-foreground`, ikincil alan için `muted/muted-foreground`, ayırıcı için `border`, ana işlem için `primary/primary-foreground` kullan. Durumu renk ve metinle birlikte ilet. Açık menü beyaz, koyu menü mevcut koyu tokenlarını kullanır.
- **Tipografi:** Sayfa başlığı 24–30 px; bölüm başlığı 18–22 px; arayüz metni 14–16 px. Finansal hücreler sağa hizalı ve tabular; biçimlendirme mevcut Türkçe yardımcılarından gelir.
- **Ölçek:** 4 px taban. Sayfa iç boşluğu telefonda 12–16 px, masaüstünde 24–32 px. Normal kontrol köşesi 8–12 px, yüzey 12–16 px. Dokunma hedefi mümkün olduğunda en az 44 px.
- **Aksiyonlar:** Tek ana primary aksiyon; yan eylem outline, düşük öncelik ghost/link, yıkıcı işlem destructive. Pending hâlinde boyutu sabit tut; tekrar gönderimi mevcut korumalarla önle.
- **Form:** Görünür etiket, doğru giriş türü ve ilişkilendirilmiş hata; uzun formu anlamlı bölümlere ayır. İşlem doğrulanmadan başarı gösterme.
- **Tablo:** Semantik başlıklar, kompakt satırlar ve klavyeyle erişilebilir yerel yatay kaydırma alanı. Mobilde kritik değerleri koru; filtre, sınır ve sayfalamayı değiştirme.
- **Dialog:** Erişilebilir ad, kapatma/iptal, görünür odak ve tetikleyiciye odak iadesi. Yıkıcı işlemin etkisini onaydan önce açıkla.
- **Yeni ekran:** İş akışını ve ana aksiyonu belirle, mevcut bileşenlere yaslan, gerçek boş/yükleme/hata durumlarını tasarla. Açık/koyu ve telefon/tablet/masaüstünü ayrı dene; klavye, kontrast, reduced motion ve taşmayı kabul matrisinde kaydet.
