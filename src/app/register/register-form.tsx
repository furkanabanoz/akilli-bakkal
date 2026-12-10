"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { registerStore, resendVerificationEmail } from "./actions";

export default function RegisterForm() {
  const [storeName, setStoreName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result = await registerStore({ storeName, name, email, password });
      if (result.success) {
        setMessage(
          result.message ??
            "Kayıt isteğiniz alındı. E-posta adresi uygunsa doğrulama bağlantısı gönderilecektir.",
        );
      } else {
        setError(result.error ?? "Kayıt tamamlanamadı.");
      }
    } catch {
      setError("Kayıt tamamlanamadı. Lütfen daha sonra tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result = await resendVerificationEmail(email);
      if (result.success) {
        setMessage(
          result.message ??
            "Kayıt isteğiniz alındı. E-posta adresi uygunsa doğrulama bağlantısı gönderilecektir.",
        );
      } else {
        setError(result.error ?? "İstek tamamlanamadı.");
      }
    } catch {
      setError("İstek tamamlanamadı. Lütfen daha sonra tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-semibold text-emerald-700">Akıllı Bakkal</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          İşletme hesabı oluştur
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Mağazanızı ve ilk yönetici hesabınızı oluşturun. Giriş için e-posta
          doğrulaması gerekir.
        </p>

        <form onSubmit={handleRegister} className="mt-6 grid gap-4">
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            Mağaza adı
            <input
              value={storeName}
              onChange={(event) => setStoreName(event.target.value)}
              required
              minLength={2}
              maxLength={120}
              autoComplete="organization"
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            Ad soyad
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              minLength={2}
              maxLength={100}
              autoComplete="name"
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            E-posta
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
              autoComplete="email"
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            Parola
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={10}
              maxLength={128}
              autoComplete="new-password"
              className="rounded-lg border border-slate-300 px-3 py-2.5"
            />
          </label>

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
            disabled={busy}
            className="rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? "İşleniyor..." : "Hesap oluştur"}
          </button>
        </form>

        <div className="mt-5 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={handleResend}
            disabled={busy || !email}
            className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50"
          >
            Doğrulama e-postasını yeniden gönder
          </button>
          <Link
            href="/login"
            className="mt-4 block text-sm text-slate-600 hover:text-emerald-700"
          >
            Zaten hesabınız var mı? Giriş yapın
          </Link>
        </div>
      </section>
    </main>
  );
}
