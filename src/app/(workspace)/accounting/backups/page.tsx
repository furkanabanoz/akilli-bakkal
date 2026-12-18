import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { backupFailures, backupHistory } from "@/lib/backup/archive";

export const dynamic = "force-dynamic";

export default async function BackupStatusPage() {
  await requireRole(["OWNER"]);
  const [history, failures] = await Promise.all([backupHistory(), backupFailures()]);
  const date = (value: string) => new Date(value).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
  return (
    <main className="mx-auto max-w-4xl space-y-4 p-4">
      <Link href="/accounting" className="text-sm underline">Muhasebeye dön</Link>
      <h1 className="text-xl font-semibold">Veritabanı yedekleme durumu</h1>
      <p className="text-sm text-muted-foreground">
        Şifreli arşiv doğrulaması, izole veritabanına geri yükleme testinden farklıdır.
        Bu ekran hiçbir veritabanına geri yükleme yapmaz. Yerel tarayıcıdaki bekleyen offline satışlar veritabanı yedeğine dahil değildir.
      </p>
      <p className="rounded border p-3 text-sm">Otomatik çalışma: zamanlayıcı kurulumu ve çalıştırma geçmişi ayrıca doğrulanmalıdır. Bir yedek dosyasının bulunması zamanlayıcının etkin olduğunu göstermez.</p>
      {failures.length > 0 && <section className="rounded border border-amber-500 p-3 text-sm"><h2 className="font-semibold">Son yedekleme hataları</h2>
        {failures.map((item, index) => <p key={index}>{date(item.createdAt)} — {item.code}</p>)}
      </section>}
      {history.length === 0 ? <p>Bu ortamda kayıtlı şifreli yedek bulunamadı.</p> : (
        <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead><tr><th>Tarih</th><th>Tür</th><th>Boyut</th><th>Arşiv kontrolü</th><th>İzole geri yükleme</th></tr></thead>
          <tbody>{history.map(item => <tr key={item.id} className="border-t">
            <td className="py-3">{date(item.createdAt)}</td><td>{item.kind}</td><td>{(item.bytes / 1024 / 1024).toFixed(2)} MB</td>
            <td>{date(item.archiveVerifiedAt)}</td><td>{item.restoreVerifiedAt ? date(item.restoreVerifiedAt) : "Henüz doğrulanmadı"}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </main>
  );
}
