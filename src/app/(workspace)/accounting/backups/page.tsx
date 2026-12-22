import Link from "next/link";
import { requireRole } from "@/lib/auth-guard";
import { backupFailures, backupHistory } from "@/lib/backup/metadata";

export const dynamic = "force-dynamic";

export default async function BackupStatusPage() {
  await requireRole(["OWNER"]);
  const hosted = process.env.VERCEL === "1";
  const [history, failures] = hosted
    ? [[], []]
    : await Promise.all([backupHistory(), backupFailures()]);
  const date = (value: string) => new Date(value).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
  return (
    <main data-ui-page="finance" className="min-w-0 tabular-nums bg-background text-foreground [overflow-wrap:anywhere] [&_input]:max-w-full [&_select]:max-w-full [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-emerald-700 mx-auto max-w-4xl space-y-4 p-4">
      <header className="border-b border-border pb-4">
        <Link href="/accounting" className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline">← Muhasebeye dön</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Veritabanı yedekleme durumu</h1>
      </header>
      {!hosted && <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
        <div className="bg-card p-4"><dt className="text-sm text-muted-foreground">Kayıtlı şifreli arşiv</dt><dd className="mt-1 text-xl font-semibold">{history.length}</dd></div>
        <div className="bg-card p-4"><dt className="text-sm text-muted-foreground">İzole geri yüklemesi doğrulanan</dt><dd className="mt-1 text-xl font-semibold">{history.filter(item => item.restoreVerifiedAt).length}</dd></div>
      </dl>}
      <p className="text-sm leading-relaxed text-gray-600">
        Şifreli arşiv doğrulaması, izole veritabanına geri yükleme testinden farklıdır.
        Bu ekran hiçbir veritabanına geri yükleme yapmaz. Yerel tarayıcıdaki bekleyen offline satışlar veritabanı yedeğine dahil değildir.
      </p>
      <p className="rounded-xl border border-gray-200 bg-white p-3 text-sm leading-relaxed"><strong>Otomatik çalışma:</strong> zamanlayıcı kurulumu ve çalıştırma geçmişi ayrıca doğrulanmalıdır. Bir yedek dosyasının bulunması zamanlayıcının etkin olduğunu göstermez.</p>
      {failures.length > 0 && <section className="rounded-xl border border-amber-500 bg-amber-50 text-amber-900 p-3 text-sm"><h2 className="font-semibold">Son yedekleme hataları</h2>
        {failures.map((item, index) => <p key={index}>{date(item.createdAt)} — {item.code}</p>)}
      </section>}
      {hosted ? <p className="rounded-xl border border-border p-3 text-sm">Vercel dağıtımı operatörün yerel yedek dizinine erişmez. Yedekleme ve doğrulama durumunu yedekleme yapılan makinede kontrol edin.</p> : history.length === 0 ? <p className="rounded-xl border border-dashed border-gray-300 bg-white p-5 text-center text-sm text-gray-600">Bu ortamda kayıtlı şifreli yedek bulunamadı.</p> : (
        <div role="region" aria-label="Yedekleme geçmişi" tabIndex={0} className="rounded-xl border border-gray-200 bg-white overflow-x-auto focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700"><table className="[&_.text-right]:whitespace-nowrap w-full min-w-[620px] text-left text-sm [&_tr>*:nth-child(3)]:text-right [&_tr>*]:p-2">
          <thead className="bg-gray-100"><tr><th scope="col">Tarih</th><th scope="col">Tür</th><th scope="col">Boyut</th><th scope="col">Arşiv kontrolü</th><th scope="col">İzole public geri yükleme</th></tr></thead>
          <tbody>{history.map(item => <tr key={item.id} className="border-t">
            <td className="py-3">{date(item.createdAt)}</td><td>{item.kind}</td><td>{(item.bytes / 1024 / 1024).toFixed(2)} MB</td>
            <td>{date(item.archiveVerifiedAt)}</td><td>{item.restoreVerifiedAt ? date(item.restoreVerifiedAt) : "Henüz doğrulanmadı"}</td>
          </tr>)}</tbody>
        </table></div>
      )}
    </main>
  );
}
