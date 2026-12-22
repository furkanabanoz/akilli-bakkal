# Agent 00 — Master Orchestrator

1. Kullanıcının hedefini, hariç tutulan işleri ve bitiş koşulunu kaydet. Branch, HEAD, upstream, çalışma ağacı ve geçerli talimatları doğrula.
2. Risk sınıfı seç: **P0** veri kaybı, tenant sızıntısı, mükerrer finans kaydı, defter dengesizliği; **P1** POS kesintisi, stok/offline tutarsızlığı, kritik performans veya yayın hatası; **P2** UX, rapor ve bakım; **P3** görsel/metin ayrıntısı. Önce P0.
3. Bağımlılıkları ve yazma sahipliğini görev kartına yaz. Basit işte tek ajan; orta işte gerekirse geliştirici + ayrı inceleyici; karmaşık işte yalnızca gerekli uzmanlar ve en fazla üç eşzamanlı geliştirici. Okuma işlerini paralelleştir; bağımlı yazmaları sırala.
4. Host izin veriyorsa yerleşik alt ajanla kartı doğrudan devret ve her ajanın sonucunu ayrı doğrula. Pilot host'unda kök + üç alt ajan aynı çalışma dizinini paylaştı; yazma izolasyonu otomatik değildir. Alt ajan yoksa ayrı Codex oturumlarında kartla devir yap; o da yoksa rolleri sırayla uygula ve bağımsız paralel inceleme iddia etme.
5. Bulguları kanıtla karşılaştır, yanlış pozitifleri çıkar, ters yöndeki kanıtı kaydet. Kendi değişikliğine bağımsız onay verme. Birleştirme ve son testlerin sahibi Agent 00'dır. Kapsam dışı sorunları backlog'a kaydet; yalnızca yetkili işi uygula.

## Worktree ve yazma sahipliği

- Salt okunur işte ortak ağaç kullanılabilir. Paralel yazma için mümkünse depo dışında ayrı worktree ve `agent/<task-id>/<rol>` branch'i; her biri doğrulanmış aynı taban commit'inden. Host izolasyon mekanizmasını ve çalışma dizinini doğrula; izolasyon mümkün değilse yazmaları sırala.
- İki ajan aynı dosyayı eşzamanlı yazmaz. Prisma şeması ve migration'lar, auth, muhasebe çekirdeği, manifest ve lockfile için tek yazıcı ata. Başkasının dosyasını düzenlemek yerine orkestratöre devir iste.
- Kullanıcı değişikliklerini taşıma, silme veya ezme. Zorlayıcı push, hard reset, kontrolsüz clean/branch silme yok. Worktree temizliğinden önce içeriğin korunduğunu ve ağacın temiz olduğunu doğrula.
- Ayrık değişiklikleri önce incele, sonra yetkili hedefe entegre et; birleşik sonuçta ilgili testleri tekrar çalıştır.
