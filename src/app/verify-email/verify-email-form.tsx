"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { verifyEmail } from "@/app/register/actions";

export default function VerifyEmailForm() {
  const tokenRef = useRef("");
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const fragment = window.location.hash;
    const token = new URLSearchParams(fragment.slice(1)).get("token");

    if (token) {
      tokenRef.current = token;
    }
    if (fragment) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
  }, []);

  async function handleVerify() {
    setBusy(true);
    setError("");
    try {
      const result = await verifyEmail(tokenRef.current);
      if (result.success) {
        setVerified(true);
      } else {
        setError(
          result.error ?? "Bağlantı geçersiz veya süresi dolmuş.",
        );
      }
    } catch {
      setError("Doğrulama tamamlanamadı. Tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">
          E-posta doğrulama
        </h1>
        <p className="mt-3 text-sm text-slate-600">
          {verified
            ? "E-posta adresiniz doğrulandı. Artık mağazanıza giriş yapabilirsiniz."
            : "Bağlantıyı doğrulamak için aşağıdaki düğmeye basın."}
        </p>
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        {verified ? (
          <Link
            href="/login"
            className="mt-6 inline-flex rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800"
          >
            Giriş yap
          </Link>
        ) : (
          <button
            type="button"
            onClick={handleVerify}
            disabled={busy}
            className="mt-6 rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? "Doğrulanıyor..." : "E-postayı doğrula"}
          </button>
        )}
        <Link
          href="/register"
          className="mt-5 block text-sm text-slate-600 hover:text-emerald-700"
        >
          Yeni bağlantı iste
        </Link>
      </section>
    </main>
  );
}
