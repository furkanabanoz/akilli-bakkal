import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { requireUser } from "@/lib/auth-guard";

export default async function SubscriptionRequired({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const user = await requireUser();
  const reason = (await searchParams).reason;
  return <section className="mx-auto my-6 max-w-xl rounded-2xl border border-border bg-card p-6 sm:p-8">
    <div className="mb-4 grid size-12 place-items-center rounded-xl bg-muted"><LockKeyhole size={24}/></div>
    <h1 className="text-2xl font-semibold">Abonelik işlemi gerekli</h1>
    <p className="mt-3 text-sm leading-6 text-muted-foreground">{reason === "module" ? "Bu işlem mevcut paket kapsamında değil." : reason === "quota" ? "Mevcut paketinizin kullanıcı veya ürün sınırına ulaştınız." : "Bu işlem için etkin bir abonelik dönemi gerekiyor."} Mevcut işletme kayıtlarınız korunur; geçmiş kayıtları ve izinli raporları görüntüleyebilirsiniz.</p>
    <div className="mt-6 flex flex-wrap gap-3">
      {user.role === "OWNER" ? <Link className="rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground" href="/subscription">Aboneliğimi yönet</Link> : <p className="text-sm font-medium">İşletme sahibinizle görüşün.</p>}
      <Link className="rounded-xl border border-border px-4 py-2.5 text-sm font-medium" href="/">İşletmeye dön</Link>
    </div>
  </section>;
}
