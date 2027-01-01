"use client";

import { useActionState, useState } from "react";
import { issueInvitation, updateInvitation, issueAssistedVerification, type InvitationResult } from "./actions";

const initial: InvitationResult = { status: "idle", message: "" };
const input = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950";
const button = "min-h-11 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50";

function Result({ state }: { state: InvitationResult }) {
  const [copiedUrl, setCopiedUrl] = useState("");
  const [copyFailed, setCopyFailed] = useState(false);
  if (state.status === "idle") return null;
  return <div role={state.status === "error" ? "alert" : "status"} className={`mt-3 rounded-xl border p-3 text-sm ${state.status === "ok" ? "border-emerald-300 bg-emerald-50 text-emerald-950" : "border-red-300 bg-red-50 text-red-950"}`}>
    <p>{state.message}</p>
    {state.url && <div className="mt-3 space-y-2">
      <p className="break-all font-semibold">{state.email}</p>
      <label className="block text-xs font-medium">Tek kullanımlık bağlantı (24 saat)<input className="mt-1 min-h-11 w-full rounded-lg border border-emerald-300 bg-white px-2 font-mono text-xs" value={state.url} readOnly onFocus={e => e.currentTarget.select()} /></label>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(state.url!); setCopiedUrl(state.url!); setCopyFailed(false); }
        catch { setCopyFailed(true); }
      }} className="min-h-10 rounded-lg bg-emerald-800 px-3 font-semibold text-white">{copiedUrl === state.url ? "Kopyalandı" : "Bağlantıyı kopyala"}</button>
      {copyFailed && <p>Otomatik kopyalama yapılamadı; alanı seçerek kopyalayın.</p>}
      <p className="text-xs leading-5">Bağlantıyı paylaşmayın, mesaj gruplarına göndermeyin. Yalnız yukarıdaki e-posta kutusuna özel olarak gönderin. Sistem otomatik e-posta göndermez. Sayfadan ayrıldıktan sonra bağlantı yeniden gösterilmez.</p>
    </div>}
  </div>;
}

export function NewInvitationForm({ requestId }: { requestId: string }) {
  const [state, action, busy] = useActionState(issueInvitation, initial);
  return <form action={action} className="space-y-4" data-testid="new-owner-invitation">
    <input type="hidden" name="requestId" value={requestId} />
    <div className="grid gap-3 md:grid-cols-3">
      <label className="grid gap-1.5 text-sm font-medium">İşletme adı<input name="storeName" className={input} required minLength={2} maxLength={120} disabled={busy} /></label>
      <label className="grid gap-1.5 text-sm font-medium">İşletme sahibinin adı<input name="name" className={input} required minLength={2} maxLength={100} disabled={busy} /></label>
      <label className="grid gap-1.5 text-sm font-medium">E-posta adresi<input name="email" type="email" className={input} required maxLength={254} disabled={busy} /></label>
    </div>
    <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" name="confirm" value="yes" required disabled={busy} /> Adresi kontrol ettim. Davet bağlantısını yalnız bu e-posta adresine göndereceğim.</label>
    <button className={button} disabled={busy}>{busy ? "Oluşturuluyor…" : "Davet oluştur"}</button>
    <Result state={state} />
  </form>;
}

export function ManageInvitationForm({ requestId, userId }: { requestId: string; userId: string }) {
  const [state, action, busy] = useActionState(updateInvitation, initial);
  return <form action={action} className="min-w-0 space-y-2">
    <input type="hidden" name="requestId" value={requestId} /><input type="hidden" name="userId" value={userId} />
    <label className="flex items-start gap-2 text-xs"><input type="checkbox" name="confirm" value="yes" required disabled={busy} /> Önceki bağlantının geçersiz olmasını onaylıyorum.</label>
    <div className="flex flex-wrap gap-2">
      <button name="operation" value="reissue" disabled={busy} className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800">Yeni bağlantı</button>
      <button name="operation" value="revoke" disabled={busy} className="min-h-10 rounded-lg border border-red-300 px-3 text-sm font-semibold text-red-700 disabled:opacity-50 dark:text-red-300">İptal et</button>
    </div>
    <Result state={state} />
  </form>;
}

export function AssistedVerificationForm({ requestId }: { requestId: string }) {
  const [state, action, busy] = useActionState(issueAssistedVerification, initial);
  return <form action={action} className="space-y-4" data-testid="assisted-owner-verification">
    <input type="hidden" name="requestId" value={requestId} />
    <label className="grid max-w-lg gap-1.5 text-sm font-medium">Kayıtta kullanılan e-posta<input name="email" type="email" className={input} required maxLength={254} disabled={busy} /></label>
    <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" name="confirm" value="yes" required disabled={busy} /> Adresi kontrol ettim; bağlantıyı yalnız bu kişinin e-posta kutusuna göndereceğim.</label>
    <button className={button} disabled={busy}>{busy ? "Hazırlanıyor…" : "Doğrulama bağlantısı oluştur"}</button>
    <Result state={state} />
  </form>;
}
