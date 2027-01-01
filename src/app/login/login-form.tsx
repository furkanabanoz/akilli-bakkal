
"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { LockKeyhole, Store } from "lucide-react";
import { lockPersonalSessions } from "@/lib/offline/lock-personnel";

const subscribe = () => () => {};

export default function LoginForm() {
  // Keep credentials out of native form submissions until React can handle sign-in.
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);

    try {
      const result = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
      });

      if (!result || result.error) {
        setError("E-posta veya parola hatalı, hesap pasif ya da e-posta adresiniz henüz doğrulanmamış olabilir.");
        return;
      }

      await lockPersonalSessions().catch(() => undefined);

      const requestedCallback = searchParams.get("callbackUrl");

      const destination =
        requestedCallback?.startsWith("/") &&
        !requestedCallback.startsWith("//") &&
        !requestedCallback.includes("\\")
          ? requestedCallback
          : "/";

      router.replace(destination);
      router.refresh();
    } catch {
      setError("Giriş sırasında bir hata oluştu. Lütfen tekrar deneyin.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8 text-foreground">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm sm:p-8">
        <div className="mb-6 border-b border-border pb-5">
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-brand-100 text-brand-800 dark:bg-emerald-950 dark:text-emerald-100">
            <Store aria-hidden="true" size={28} />
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">
            Akıllı Bakkal
          </h1>

          <p className="mt-1 text-sm text-muted-foreground">
            Devam etmek için hesabınıza giriş yapın.
          </p>
        </div>

        <form method="post" onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              E-posta adresi
            </label>

            <input
              disabled={!ready}
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="ornek@market.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />

          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              Parola
            </label>

            <input
              disabled={!ready}
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Parolanızı girin"
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
            />
            <div className="mt-1 flex justify-end">
              <Link href="/forgot-password" className="inline-flex min-h-9 items-center text-sm font-medium text-emerald-700 hover:underline">
                Şifremi Unuttum
              </Link>
            </div>
          </div>

          {error && (
            <p
              role="alert"
              aria-live="polite"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!ready || isSubmitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LockKeyhole size={17} aria-hidden="true" />
            {isSubmitting ? "Giriş yapılıyor..." : "Giriş yap"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs leading-5 text-slate-500">
          Hesabınız doğrulama bekliyorsa yeni bağlantı isteyebilirsiniz. Personel hesabınız için işletme yöneticinize danışın.
        </p>
        <p className="mt-3 text-center text-sm"><Link href="/verify-email/resend" className="font-medium text-brand-600 hover:underline">Doğrulama bağlantısını yeniden iste</Link></p>
        <p className="mt-3 text-center text-sm text-emerald-700">
          <Link href="/register" className="font-medium hover:underline">
            Yeni işletme hesabı oluştur
          </Link>
        </p>
        <nav aria-label="Tanıtım ve yardım" className="mt-5 flex flex-wrap justify-center gap-4 border-t border-border pt-4 text-sm"><Link href="/tanitim" className="text-muted-foreground hover:underline">Ana sayfa</Link><Link href="/yardim" className="text-muted-foreground hover:underline">Yardım</Link></nav>
      </section>
    </main>
  );
}
