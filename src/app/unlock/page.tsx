import { requireUser, safeWorkspaceReturnTo } from "@/lib/auth-guard";
import { unlockWorkspace } from "./actions";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function WorkspaceUnlockPage({ searchParams }: Props) {
  await requireUser();
  const params = await searchParams;
  const next = safeWorkspaceReturnTo(first(params.next));
  const error = first(params.error);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-semibold text-emerald-700">Akıllı Bakkal</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-950">
          İşletme alanını açın
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Satış ekranı dışındaki işletme bilgilerine erişmek için kendi hesap
          şifrenizi doğrulayın. Erişim, satış ekranına geçtiğinizde veya
          oturumu kapattığınızda yeniden kilitlenir.
        </p>
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {error === "limited"
              ? "Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin."
              : "Şifre doğrulanamadı. Tekrar deneyin."}
          </p>
        )}
        <form action={unlockWorkspace} className="mt-6 space-y-4">
          <input type="hidden" name="next" value={next} />
          <label className="block text-sm font-medium text-slate-800">
            Hesap şifresi
            <input
              type="password"
              name="password"
              required
              autoComplete="current-password"
              maxLength={1024}
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5"
            />
          </label>
          <button className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white hover:bg-emerald-800">
            Güvenli alanı aç
          </button>
        </form>
      </section>
    </main>
  );
}
