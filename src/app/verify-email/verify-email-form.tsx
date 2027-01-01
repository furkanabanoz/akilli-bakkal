"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { verifyEmail } from "@/app/register/actions";

const subscribe = () => () => {};

export default function VerifyEmailForm() {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const tokenRef = useRef("");
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function readFragment() {
      const fragment = window.location.hash;
      const token = new URLSearchParams(fragment.slice(1)).get("token");
      if (fragment) {
        tokenRef.current = token ?? "";
        window.history.replaceState(
          null, "", `${window.location.pathname}${window.location.search}`,
        );
      }
    }
    function newLink() {
      readFragment();
      setVerified(false);
      setError("");
    }
    readFragment();
    window.addEventListener("hashchange", newLink);
    return () => window.removeEventListener("hashchange", newLink);
  }, []);

  async function handleVerify() {
    if (!ready || busy) return;
    if (!/^[a-f0-9]{64}$/.test(tokenRef.current)) {
      setError("Doğrulama bağlantısı eksik veya geçersiz. Aşağıdaki bağlantıdan yenisini isteyin.");
      return;
    }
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
    <main className="flex min-h-screen items-center justify-center bg-background text-foreground px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <h1 className="text-2xl font-bold text-foreground">
          E-posta doğrulama
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {verified
            ? "E-posta adresiniz doğrulandı. Artık mağazanıza giriş yapabilirsiniz."
            : "E-postadaki bağlantıyı açtıysanız aşağıdaki düğmeye basın. Bağlantınız yoksa veya süresi dolduysa yeniden isteyebilirsiniz."}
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
            disabled={!ready || busy}
            className="mt-6 rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? "Doğrulanıyor..." : "E-postayı doğrula"}
          </button>
        )}
        <Link
          href="/verify-email/resend"
          className="mt-5 block text-sm text-muted-foreground hover:text-emerald-700"
        >
          Yeni bağlantı iste
        </Link>
      </section>
    </main>
  );
}
