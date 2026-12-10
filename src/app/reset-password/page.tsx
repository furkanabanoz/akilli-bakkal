
"use client";

import { useState, type FormEvent } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  LockKeyhole,
  Store,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
} from "lucide-react";
import { resetPassword } from "./actions";

export default function ResetPasswordPage() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const passwordValid = password.length >= 10 && password.length <= 128;
  const passwordsMatch =
    confirmPassword.length > 0 && password === confirmPassword;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (!token || !/^[a-f0-9]{64}$/.test(token)) {
      setError("Şifre sıfırlama bağlantısı geçersiz.");
      return;
    }

    if (!passwordValid) {
      setError("Şifreniz 10 ile 128 karakter arasında olmalıdır.");
      return;
    }

    if (!passwordsMatch) {
      setError("Girdiğiniz şifreler eşleşmiyor.");
      return;
    }

    setBusy(true);

    try {
      const result = await resetPassword(token, password);

      if (!result.success) {
        setError(result.error ?? "Şifre sıfırlanamadı. Tekrar deneyin.");
        return;
      }

      router.replace("/login?reset=success");
      router.refresh();
    } catch {
      setError("Bir hata oluştu. Lütfen tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-200/50">

        <div className="px-6 pb-8 pt-9 sm:px-8">
          <div className="mb-7 flex flex-col items-center text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800">
              <Store size={32} />
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Akıllı Bakkal
            </h1>

            <p className="mt-2 text-sm text-slate-500">
              Hesabınız için yeni bir şifre belirleyin.
            </p>
          </div>

          <div className="mb-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Yeni Şifre Oluştur
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Güvenliğiniz için en az 10 karakter kullanın.
            </p>
          </div>

          {!token ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4">
              <div className="flex items-center gap-2 text-red-700">
                <AlertCircle size={20} />
                <span className="font-semibold">
                  Geçersiz bağlantı
                </span>
              </div>
              <p className="mt-2 text-sm text-red-600">
                Şifre sıfırlama bağlantısı eksik veya hatalı.
                Lütfen yeni bir bağlantı isteyin.
              </p>
              <Link
                href="/forgot-password"
                className="mt-3 inline-block text-sm font-semibold text-red-700 underline"
              >
                Yeni bağlantı iste
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="password"
                  className="mb-2 block text-sm font-medium text-slate-700"
                >
                  Yeni şifre
                </label>

                <div className="relative">
                  <LockKeyhole
                    size={18}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={10}
                    maxLength={128}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="En az 10 karakter"
                    className="w-full rounded-lg border border-slate-300 py-3 pl-10 pr-11 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                  />

                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                  </button>
                </div>

                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="text-slate-500">
                    En az 10 karakter
                  </span>
                  {passwordValid && (
                    <span className="flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 size={14} />
                      Uygun
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="confirmPassword"
                  className="mb-2 block text-sm font-medium text-slate-700"
                >
                  Yeni şifre tekrar
                </label>

                <div className="relative">
                  <LockKeyhole
                    size={18}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />

                  <input
                    id="confirmPassword"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    minLength={10}
                    maxLength={128}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Şifrenizi tekrar girin"
                    className="w-full rounded-lg border border-slate-300 py-3 pl-10 pr-11 text-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      setShowConfirmPassword(!showConfirmPassword)
                    }
                    aria-label={
                      showConfirmPassword ? "Şifreyi gizle" : "Şifreyi göster"
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={19} />
                    ) : (
                      <Eye size={19} />
                    )}
                  </button>
                </div>

                {passwordsMatch && (
                  <p className="mt-2 flex items-center gap-1 text-xs text-emerald-700">
                    <CheckCircle2 size={14} />
                    Şifreler eşleşiyor.
                  </p>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                >
                  <AlertCircle size={18} className="shrink-0" />
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !passwordValid || !passwordsMatch}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LockKeyhole size={18} />
                {busy ? "Şifre güncelleniyor..." : "Şifremi Güncelle"}
              </button>
            </form>
          )}

          <div className="mt-7 border-t border-slate-100 pt-5">
            <Link
              href="/login"
              className="flex items-center justify-center gap-2 text-sm font-medium text-slate-500 transition hover:text-emerald-700"
            >
              <ArrowLeft size={16} />
              Giriş ekranına dön
            </Link>
          </div>
        </div>

        <div className="border-t border-slate-100 bg-slate-50 px-6 py-4 text-center">
          <p className="text-xs text-slate-400">
            Akıllı Bakkal · Güvenli Hesap Yönetimi
          </p>
        </div>
      </section>
    </main>
  );
}
