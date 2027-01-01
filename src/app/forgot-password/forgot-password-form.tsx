
"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { requestPasswordReset } from "./actions";

const subscribe = () => () => {};

export default function ForgotPasswordForm({ availabilityError }: { availabilityError: string | null }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready || busy || availabilityError) return;
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result = await requestPasswordReset(email);

      if (result.success) {
        setMessage(result.message ?? "İşlem tamamlandı.");
      } else {
        setError(result.error ?? "Bir hata oluştu.");
      }
    } catch {
      setError("Bir hata oluştu. Tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background text-foreground p-4">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-foreground">
          Şifremi Unuttum
        </h1>

        <p className="mt-2 text-sm text-muted-foreground">
          {availabilityError ? "Otomatik parola sıfırlama, e-posta hizmeti yeniden etkinleştirildiğinde kullanılabilir." : "Hesabınıza kayıtlı e-posta adresini girin."}
        </p>

        {availabilityError ? <div role="status" className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950"><p>Şu anda sıfırlama bağlantısı gönderilemiyor. Parolanızı veya hesap bağlantılarınızı kimseyle paylaşmayın.</p><Link href="/yardim" className="mt-2 inline-block font-semibold underline">Hesap yardımı</Link></div> : <form method="post" onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block text-sm font-medium" htmlFor="reset-email">E-posta adresi</label>
          <input
            id="reset-email"
            disabled={!ready || busy || Boolean(availabilityError)}
            autoComplete="email"
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-posta adresiniz"
            className="w-full rounded-lg border border-border bg-background p-3 outline-none focus:border-emerald-600"
          />

          {message && (
            <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
              {message}
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!ready || busy || Boolean(availabilityError)}
            className="w-full rounded-lg bg-emerald-700 p-3 font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Gönderiliyor..." : "Sıfırlama bağlantısı gönder"}
          </button>
        </form>}

        <Link
          href="/login"
          className="mt-6 block text-center text-sm font-medium text-emerald-700"
        >
          Giriş ekranına dön
        </Link>
      </section>
    </main>
  );
}
