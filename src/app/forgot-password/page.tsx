
"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { requestPasswordReset } from "./actions";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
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
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <section className="w-full max-w-md rounded-2xl border bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">
          Şifremi Unuttum
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Hesabınıza kayıtlı e-posta adresini girin.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <input
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-posta adresiniz"
            className="w-full rounded-lg border p-3 outline-none focus:border-emerald-600"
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
            disabled={busy}
            className="w-full rounded-lg bg-emerald-700 p-3 font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Gönderiliyor..." : "Sıfırlama bağlantısı gönder"}
          </button>
        </form>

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
