# Tarihsel mükerrer alış faturası incelemesi

Alış faturaları → Mükerrer fatura incelemesi. OWNER/MANAGER için isteğe bağlı, salt okunur bir tarihsel kontrol. Sayfa açılışında tarama yapılmaz; kullanıcı incelemeyi seçtiğinde son 30 belge günü gelir. En fazla 90 belge günü ve ilk 50 aday grup görüntülenir; ek gruplar varsa tarih aralığı daraltılır.

Aynı mağaza, tedarikçi, UTC takvim günü olarak saklanan fatura tarihi ve harf duyarsız **literal** fatura numarası ile iki veya daha fazla kayıt, en az biri bağımsız alış ise aday gruptur. Yalnızca sipariş teslimlerinden oluşan gruplar gösterilmez. Fatura tarihinin yerine kayıt tarihi kullanılmaz; tarihsiz veya boş numaralı kayıtlar kapsam dışıdır. Tarihsel, standart dışı saat bilgisi içeren fatura tarihleri de UTC takvim günü olarak değerlendirilir. Numara metnindeki joker karakterler desen olarak yorumlanmaz.

Her grupta toplam kayıt ve bağımsız alış/sipariş teslimi dağılımı bulunur. Tedarikçi ve gün geçmişi bağlantısı o tedarikçinin o belge günündeki tüm faturalarını gösterir; başka faturalar da listelenebilir. Geçmişte işlem türü de gösterilir.

Bir aday, kesin mükerrer kayıt veya yanlış muhasebe kaydı demek değildir. Belge, tedarikçi ekstresi, ödeme ve stok hareketleri incelenmelidir. Bu ekran yeni kayıt oluşturmaz, silmez, düzeltme veya iade başlatmaz. Şema değişikliği ya da migration gerekmez.
