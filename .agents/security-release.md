# Güvenlik ve yayın

- Sunucuda kimliği, OWNER/MANAGER/CASHIER rolünü ve mağazayı her hassas sorgu/yazmada doğrula. İstemci kimlikleri ve verileri güvenilmezdir. Kontrolleri test geçsin diye devre dışı bırakma.
- Sırlar, parolalar, bağlantı dizeleri, dump ve arşivler Git'e, raporlara veya dağıtıma girmez. Git ignore tek başına Next/Vercel çıktı izleme kontrolü değildir. Sentetik yerel dosyalarla trace ve paket kontrolü yap; mevcut gerçek yedekleri okumadan veya kopyalamadan çalış.
- Vercel işlevlerinin yerel dosya alanı kalıcı yedek deposu değildir; yerel CLI yazma/restore işini web okumalarından ayırmayı değerlendir. Arşiv bütünlüğü, geri yükleme provası, yedek konumu ve tarihçenin doğruluğu korunmalı.
- Onay olmadan push, deploy, production migration veya veri yazma/silme, test verisi temizliği, mağaza reseti, sır değiştirme ve yeni ücretli kaynak yok. Migration hazırlamak ve production'a uygulamak ayrı işlerdir.
- Yayın öncesi hedef branch ve build kanıtı, gerekli migration sırası, doğrulanmış yedek, rollback/ileri düzeltme adımı ve yayın sonrası kontroller raporlanır. Deployment ve migration gerçekten çalışmadıysa tamamlandı yazılmaz.
