import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requirePlatformAdmin } from "@/lib/saas/admin-auth";
import { listOwnerInvitations } from "@/lib/saas/owner-invitations";
import { formatPlatformDate, queryPage } from "@/lib/saas/platform-tools";
import { ToolShell, panel, muted, Empty } from "../tool-shell";
import { AssistedVerificationForm, ManageInvitationForm, NewInvitationForm } from "./invitation-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "İşletme davetleri", robots: { index: false, follow: false } };

export default async function InvitationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const admin = await requirePlatformAdmin();
  const page = queryPage((await searchParams).page);
  const { users, more } = await listOwnerInvitations(page);
  return <ToolShell admin={admin} title="İşletme davetleri" description="Otomatik e-posta hizmetine ihtiyaç duymadan, işletme sahiplerini kontrollü olarak sisteme davet edin.">
    <section className={panel}>
      <h2 className="text-lg font-semibold">Yeni işletme daveti</h2>
      <p className={`mb-5 mt-1 ${muted}`}>Yeni, bağımsız bir işletme ve henüz giriş yapamayan yönetici hesabı hazırlanır. Daveti alan kişi kendi parolasını belirler. Abonelik veya ödeme oluşturulmaz.</p>
      <NewInvitationForm requestId={randomUUID()} />
    </section>
    <section className={panel}>
      <h2 className="text-lg font-semibold">Yarım kalan normal kayıt</h2>
      <p className={`mb-4 mt-1 ${muted}`}>Daha önce kayıt olmuş ancak e-postası doğrulanmamış işletme sahibi için yeni doğrulama bağlantısı hazırlayın. Aynı hesap ve mağaza korunur; alıcının kayıt sırasında seçtiği parolayı girmesi gerekir. Unutulan parola bu işlemle değiştirilemez.</p>
      <AssistedVerificationForm requestId={randomUUID()} />
    </section>
    <section className={panel}>
      <h2 className="text-lg font-semibold">Etkinleştirilmemiş davetler</h2>
      <p className={`mb-4 mt-1 ${muted}`}>Süresi dolmuş veya iptal edilmiş kayıtların e-postası ayrılmış kalır. Aynı kişi için yeni bağlantı üretilebilir; kayıt silinmez. Doğrulanmış hesaplar burada gösterilmez.</p>
      {!users.length ? <Empty>Bu sayfada bekleyen davet bulunamadı.</Empty> : <div className="space-y-3">
        {users.map(user => <article key={user.id} className="grid min-w-0 gap-4 rounded-xl border p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] dark:border-slate-700">
          <div className="min-w-0">
            <p className="break-words font-semibold">{user.store.name}</p><p className="break-words text-sm">{user.name}</p><p className="break-all text-sm">{user.email}</p>
            <p className={`mt-2 ${muted}`}>{!user.expiresAt ? "İptal edildi" : user.expiresAt <= new Date() ? "Süresi doldu" : "Bağlantı geçerli"} · {user.expiresAt ? formatPlatformDate(user.expiresAt, true) : "Yeni bağlantı gerekli"}</p>
          </div>
          <ManageInvitationForm requestId={randomUUID()} userId={user.id} />
        </article>)}
      </div>}
      <nav className="mt-4 flex items-center gap-3 text-sm" aria-label="Davet sayfaları">
        {page > 1 && <Link href={`/platform/invitations?page=${page - 1}`} className="rounded-lg border px-3 py-2">Önceki</Link>}
        <span>Sayfa {page}</span>
        {more && <Link href={`/platform/invitations?page=${page + 1}`} className="rounded-lg border px-3 py-2">Sonraki</Link>}
      </nav>
    </section>
  </ToolShell>;
}
