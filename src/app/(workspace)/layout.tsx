import AppShell from "@/components/app-shell";
import Link from "next/link";
import { readTenantAccess } from "@/lib/saas/tenant-access";
import { requireUser } from "@/lib/auth-guard";

export default async function WorkspaceLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser();

  const access = await readTenantAccess(user.storeId);
  return <AppShell user={user}>
    {access.mode === "READ_ONLY" && <div role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      Abonelik nedeniyle yeni işlemler sınırlı. Mevcut kayıtlar, raporlar ve gerekli düzeltme işlemleri korunur.
      {user.role === "OWNER" && <Link className="ml-2 font-semibold underline" href="/subscription">Aboneliğimi yönet</Link>}
    </div>}
    {children}
  </AppShell>;
}
