"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Mail, ShieldCheck, Store } from "lucide-react";
import { registerStore } from "./actions";

const subscribe = () => () => {};
const field = "min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-foreground focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60";
const button = "inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50";

export default function RegisterForm({ availabilityError, free, inviteContact, verificationContact }: { availabilityError: string | null; free: boolean; inviteContact: string | null; verificationContact: string | null }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const [storeName, setStoreName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const disabled = !ready || busy || Boolean(availabilityError);
  const resendHref = "/verify-email/resend";

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setError("");
    if (password !== confirmation) {
      setError("Parolalar eşleşmiyor.");
      return;
    }
    setBusy(true);
    try {
      const result = await registerStore({ storeName, name, email, password });
      if (result.success) {
        setPassword("");
        setConfirmation("");
        setSent(true);
      } else setError(result.error ?? "Kayıt tamamlanamadı. Lütfen tekrar deneyin.");
    } catch {
      setError("Kayıt şu anda tamamlanamadı. Lütfen tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-background px-4 py-8 text-foreground sm:py-12">
      <div className="mx-auto max-w-5xl">
        <nav aria-label="Kayıt gezinmesi" className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link href="/tanitim" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft size={16} aria-hidden="true" /> Tanıtım sayfası</Link>
          <Link href="/login" className="text-sm font-semibold text-brand-600 hover:underline">Zaten hesabım var</Link>
        </nav>
        <div className="grid overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:grid-cols-[0.85fr_1.15fr]">
          <aside className="bg-[#103f32] p-6 text-white sm:p-9">
            <Store size={30} aria-hidden="true" />
            <p className="mt-4 text-sm font-semibold text-[#b9dfcd]">Akıllı Bakkal</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight">Mağazanızı ilk adımda hazırlayın.</h2>
            <p className="mt-3 text-sm leading-6 text-[#d5e9df]">{free ? "Ücretsiz erişim. Kart ve banka bilgisi gerekmez." : "Hesap oluşturmak kendiliğinden ücretli üyelik başlatmaz."}</p>
            <ol className="mt-7 space-y-5 text-sm">
              <li className="flex gap-3"><Store size={20} className="shrink-0" aria-hidden="true" /> {availabilityError ? "Platform yöneticisinden işletme daveti isteyin." : "İşletmenizin yönetici hesabını oluşturun."}</li>
              <li className="flex gap-3"><Mail size={20} className="shrink-0" aria-hidden="true" /> {availabilityError ? "E-posta adresinize özel davet bağlantısıyla kendi parolanızı belirleyin." : "E-posta adresinizi doğrulayın."}</li>
              <li className="flex gap-3"><ShieldCheck size={20} className="shrink-0" aria-hidden="true" /> Kendi mağazanıza giriş yapıp ürünlerinizi ekleyin.</li>
            </ol>
            <Link href="/yardim" className="mt-8 inline-block text-sm font-medium underline underline-offset-4">Başlangıç ve yardım kılavuzu</Link>
          </aside>
          <section className="min-w-0 p-6 sm:p-9">
            <h1 className="text-2xl font-semibold tracking-tight">İşletme hesabı oluştur</h1>
            <p className="mt-2 text-sm text-muted-foreground">İşletmenize özel çalışma alanı ve ilk yönetici hesabı.</p>
            {availabilityError ? (
              <div role="status" className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                <p className="font-semibold">Yeni kayıtlar geçici olarak kullanılamıyor</p>
                <p className="mt-2">{availabilityError}</p>
                <p className="mt-2">Mevcut, doğrulanmış hesaplarla giriş yapılabilir. Yeni işletmeler kişiye özel davetle açılabilir.</p>
                {inviteContact ? <div className="mt-4 grid gap-2"><a href={inviteContact} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-800 px-4 py-2 font-semibold text-white hover:bg-emerald-900">İşletme daveti iste</a><p className="text-xs leading-5">E-posta uygulamanız açılır. İşletme adınızı ve ad soyadınızı yazın; parolanızı veya bağlantılarınızı paylaşmayın.</p></div> : <p className="mt-3 font-medium">Henüz herkese açık destek adresi tanımlanmadı. Sizi davet eden platform yöneticisiyle iletişime geçin veya misafir demoyu deneyin.</p>}
                <Link href="/davet" className="mt-3 block font-semibold underline">Davet bağlantım var</Link>
                <Link href="/demo" className="mt-3 block font-semibold underline">Misafir olarak dene</Link>
                <Link href="/login" className="mt-3 inline-block font-semibold underline">Giriş ekranına dön</Link>
              </div>
            ) : sent ? (
              <div role="status" className="mt-6 rounded-xl border border-border bg-background p-5">
                <CheckCircle2 className="text-brand-600" size={30} aria-hidden="true" />
                <h2 className="mt-3 text-xl font-semibold">E-posta kutunuzu kontrol edin</h2>
                <p className="mt-2 break-all text-sm font-medium">{email.trim()}</p>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">Adres yeni veya doğrulama bekleyen bir hesaba uygunsa, doğrulama bağlantısı gönderilir. Posta ve istenmeyen e-posta klasörlerini kontrol edin. Bağlantı gelmediyse yeniden isteyin. Daha önce doğruladıysanız giriş yapabilirsiniz.</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Link href={resendHref} className={button}>Yeni bağlantı iste</Link>
                  <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-brand-600 hover:underline">Giriş yap</Link>
                </div>
                <button type="button" className="mt-4 text-sm text-muted-foreground underline" onClick={() => { setSent(false); setError(""); }}>E-posta adresini değiştir</button>
              </div>
            ) : (
              <form method="post" onSubmit={handleRegister} className="mt-6 grid gap-4">
                <label className="grid gap-1.5 text-sm font-medium">Mağaza adı<input className={field} disabled={disabled} required minLength={2} maxLength={120} autoComplete="organization" value={storeName} onChange={e => setStoreName(e.target.value)} /></label>
                <label className="grid gap-1.5 text-sm font-medium">Ad soyad<input className={field} disabled={disabled} required minLength={2} maxLength={100} autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></label>
                <label className="grid gap-1.5 text-sm font-medium">E-posta<input className={field} disabled={disabled} required type="email" maxLength={254} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label>
                <div>
                  <label htmlFor="registration-password" className="mb-1.5 block text-sm font-medium">Parola</label>
                  <div className="relative">
                    <input id="registration-password" className={field + " pr-12"} disabled={disabled} required type={visible ? "text" : "password"} minLength={10} maxLength={128} autoComplete="new-password" aria-describedby="password-help" value={password} onChange={e => setPassword(e.target.value)} />
                    <button type="button" disabled={disabled} aria-label={visible ? "Parolayı gizle" : "Parolayı göster"} onClick={() => setVisible(v => !v)} className="absolute inset-y-0 right-1 flex w-10 items-center justify-center text-muted-foreground">{visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
                  </div>
                  <p id="password-help" className="mt-1.5 text-xs text-muted-foreground">10–128 karakter kullanın.</p>
                </div>
                <label className="grid gap-1.5 text-sm font-medium">Parolayı tekrar yazın<input className={field} disabled={disabled} required type={visible ? "text" : "password"} minLength={10} maxLength={128} autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
                {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
                <button type="submit" disabled={disabled} className={button}>{busy ? "Hesap oluşturuluyor..." : "Hesap oluştur"}</button>
              </form>
            )}
            <div className="mt-6 border-t border-border pt-4 text-sm">
              <p className="text-muted-foreground">Daha önce kayıt oldunuz ama bağlantı gelmedi mi?</p>
              {availabilityError ? <><p className="mt-1 text-muted-foreground">Yeniden hesap açmayın. Mevcut kayıt parolanızla doğrulama yapabilirsiniz; yeni bağlantı için platform yöneticisine başvurun.</p>{verificationContact && <a className="mt-2 inline-block font-medium text-brand-600 hover:underline" href={verificationContact}>Mevcut hesabım için doğrulama bağlantısı iste</a>}</> : <Link href={resendHref} className="mt-1 inline-block font-medium text-brand-600 hover:underline">Doğrulama e-postasını yeniden iste</Link>}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
