"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { activateInvitation } from "./actions";

const subscribe = () => () => {};
const input = "min-h-11 rounded-lg border border-border bg-background px-3 py-2";
const button = "inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50";

export default function InviteForm() {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const token = useRef("");
  const [linkState, setLinkState] = useState<"checking" | "valid" | "missing">("checking");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    function readFragment(initial: boolean) {
      if (window.location.hash) {
        token.current = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
        window.history.replaceState(null, "", window.location.pathname);
      } else if (!initial) {
        token.current = "";
      }
      setLinkState(/^[a-f0-9]{64}$/.test(token.current) ? "valid" : "missing");
    }
    readFragment(true);
    function changed() { readFragment(false); setError(""); setDone(false); setEmail(""); setPassword(""); setConfirmation(""); }
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy || done) return;
    if (!/^[a-f0-9]{64}$/.test(token.current)) { setError("Davet bağlantısını e-posta kutunuzdan yeniden açın."); return; }
    if (password !== confirmation) { setError("Parolalar eşleşmiyor."); return; }
    if (password.length < 10 || new TextEncoder().encode(password).length > 72) { setError("Parola en az 10 karakter ve UTF-8 olarak en fazla 72 bayt olmalıdır."); return; }
    setBusy(true); setError("");
    try {
      const result = await activateInvitation(token.current, email, password);
      if (result.success) { token.current = ""; setPassword(""); setConfirmation(""); setDone(true); }
      else setError(result.error);
    } catch { setError("İşlem tamamlanamadı. Bağlantınızı kontrol edin ve yeniden deneyin."); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-10 text-foreground">
    <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <ShieldCheck className="text-emerald-700 dark:text-emerald-400" size={32} aria-hidden="true" />
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">{done ? "İşletmeniz hazır" : "İşletme davetini etkinleştir"}</h1>
      {done ? <div role="status" className="mt-4 space-y-5"><p className="text-sm leading-6 text-muted-foreground">Hesabınız etkinleştirildi. Belirlediğiniz parolayla giriş yaparak işletmenizi hazırlayın.</p><Link href="/login" className={button}>Giriş yap</Link></div> : linkState === "checking" ? <p role="status" className="mt-4 text-sm text-muted-foreground">Davet bağlantısı kontrol ediliyor…</p> : linkState === "missing" ? <div className="mt-4 grid gap-4">
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950">Davet bağlantısı eksik veya geçersiz. İşletmenize özel bağlantıyı e-posta kutunuzdan açın. Bağlantınız yoksa yeni davet isteyin.</p>
        <Link href="/register" className={button}>Kayıt ve davet seçenekleri</Link>
      </div> : <>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">Davetin gönderildiği e-posta adresini girin ve yalnız sizin bileceğiniz bir parola oluşturun. Davet 24 saat geçerlidir ve bir kez kullanılabilir.</p>
        <form method="post" onSubmit={submit} className="mt-5 grid gap-4" data-testid="activate-owner-invitation">
          <label className="grid gap-1.5 text-sm font-medium">E-posta adresi<input type="email" required autoComplete="username" maxLength={254} className={input} value={email} onChange={e => setEmail(e.target.value)} disabled={!ready || busy} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Yeni parola<input type="password" required autoComplete="new-password" minLength={10} maxLength={72} className={input} value={password} onChange={e => setPassword(e.target.value)} disabled={!ready || busy} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Parolayı tekrar girin<input type="password" required autoComplete="new-password" minLength={10} maxLength={72} className={input} value={confirmation} onChange={e => setConfirmation(e.target.value)} disabled={!ready || busy} /></label>
          {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
          <button className={button} disabled={!ready || busy}>{busy ? "Etkinleştiriliyor…" : "Hesabımı etkinleştir"}</button>
        </form>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">Otomatik parola sıfırlama e-posta hizmeti kullanılamıyorsa parolanızı güvenli biçimde saklayın. Davetinizi ve parolanızı başka kişilerle paylaşmayın.</p>
      </>}
      <div className="mt-6 flex flex-wrap gap-4 border-t border-border pt-4 text-sm"><Link className="font-medium hover:underline" href="/yardim">Hesap yardımı</Link><Link className="font-medium hover:underline" href="/tanitim">Tanıtım sayfası</Link></div>
    </section>
  </main>;
}
