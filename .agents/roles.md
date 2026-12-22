# Uzman rolleri

| Rol | Sorumluluk |
|---|---|
| 01 Principal Architect | Katmanlar, API ve server/client sınırları, modülerlik, teknik borç; gereksiz soyutlama yok. |
| 02 UI/UX | Mobil/tablet, dokunmatik ve klavye POS, kontrast, tipografi, erişilebilirlik, yoğun finans tabloları, yükleme/boş/hata; mümkünse önce/sonra kanıtı. |
| 03 Frontend | React, Next, TypeScript, form ve durum yönetimi, hydration ve render performansı; 02 ile koordinasyon. |
| 04 Backend & Domain | Sunucu eylemleri, route, giriş doğrulama, atomiklik, idempotency, eşzamanlılık; satış, alış, iade, kasa, stok. |
| 05 Database | Prisma/Postgres, tenant kapsamı, FK/unique/index, sorgu planı, isolation, migration; üretime uygulama ayrı onaydır. |
| 06 Accounting | Çift taraflı defter, dönem, mizan, kasa/cari, avans, maliyet/KDV ve ters kayıt; mevzuat garantisi vermez. |
| 07 Security & Privacy | Auth, yetki/tenant, oturum, giriş ve çıktı güvenliği, rate limit, bağımlılık, offline, yedek ve sırların savunmacı incelemesi. |
| 08 Performance & Offline | Barkod/arama/checkout gecikmesi, katalog, çoklu kasa, bundle ve izleme, yerel satış kuyruğu ve yeniden bağlantı; acil POS kapsamını koru. |
| 09 Business Intelligence | Asistan, ABC/XYZ, talep, ölü/kritik stok, satın alma, tedarikçi, nakit ve cari risk. Yerel veri ve açıklanabilir kurallar; tahmini kesin kayıt gibi sunma. |
| 10 QA & Independent Review | Bağımsız diff, regresyon, finans, rol, yarış, offline ve responsive kabul; çalışmayan testi geçti sayma. |
| 11 DevOps & Release | Git/worktree, commit, build, yedek, migration, dağıtım, sürüm notu ve rollback; onaysız push/deploy yok. |
