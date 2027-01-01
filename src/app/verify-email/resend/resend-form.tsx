"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { resendVerificationEmail } from "@/app/register/actions";

const subscribe = () => () => {};

export default function ResendForm({ availabilityError, verificationContact }: { availabilityError: string | null; verificationContact: string | null }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const disabled = !ready || busy || Boolean(availabilityError) || Boolean(message);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setBusy(true);
    setError("");
    try {
      const result = await resendVerificationEmail(email);
      if (result.success) setMessage("İsteğiniz alındı. Adres doğrulama bekleyen bir hesapla eşleşiyorsa yeni bağlantı gönderilir. Posta ve spam klasörlerinizi kontrol edin.");
      else setError(result.error ?? "İstek tamamlanamadı.");
    } catch {
      setError("İstek şu anda tamamlanamadı. Daha sonra tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="grid min-h-dvh place-items-center bg-background px-4 py-8 text-foreground">
    <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <Mail size={30} className="text-brand-600" aria-hidden="true" />
      <h1 className="mt-4 text-2xl font-semibold">Doğrulama bağlantısını yeniden iste</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{availabilityError ? "Yeni bir mağaza açmanız gerekmez. Önceki kayıt e-posta adresinizi ve parolanızı kullanın." : "Kayıt olurken kullandığınız e-posta adresini yazın. Yeni bir mağaza açmanız gerekmez."}</p>
      {availabilityError ? <div role="status" className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950"><p>{availabilityError}</p><p className="mt-2">Platform yöneticisi mevcut kaydınız için bağlantı üretebilir. Bağlantı yalnız kayıtlı e-posta adresinize gönderilmelidir. Parolanızı kimseyle paylaşmayın.</p>{verificationContact ? <a href={verificationContact} className="mt-3 inline-block font-semibold underline">Mevcut hesabım için doğrulama bağlantısı iste</a> : <p className="mt-2 font-medium">Henüz herkese açık destek adresi tanımlanmadı.</p>}</div> :
      <form method="post" onSubmit={handleSubmit} className="mt-5 grid gap-4">
        <label className="grid gap-2 text-sm font-medium">E-posta adresi<input type="email" autoComplete="email" required maxLength={254} disabled={disabled} value={email} onChange={e => setEmail(e.target.value)} className="min-h-11 rounded-lg border border-border bg-background px-3 py-2" /></label>
        {message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {message ? <button type="button" onClick={() => { setMessage(""); setEmail(""); }} className="text-sm font-medium text-brand-600 underline">Başka bir adres kullan</button> : <button type="submit" disabled={disabled} className="min-h-11 rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{busy ? "Gönderiliyor..." : "Bağlantı iste"}</button>}
      </form>}
      <nav aria-label="Hesap yardımı" className="mt-6 grid gap-3 text-sm"><Link className="font-medium text-brand-600 hover:underline" href="/login">Giriş yap</Link><Link className="text-muted-foreground hover:underline" href="/register">Yeni işletme hesabı oluştur</Link><Link className="text-muted-foreground hover:underline" href="/yardim">Kayıt ve giriş yardımı</Link></nav>
    </section>
  </main>;
}
