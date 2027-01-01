"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  paymentFormData, paymentFromFields, paymentReceiptMatches,
  paymentStorageKey, paymentNeedsTill,
  type PaymentReceipt, type PaymentScope, type PendingPayment, type TillBoundPaymentScope,
} from "@/lib/payment-recovery";
import {
  beginSharedPaymentAttempt, claimSharedPayment, finishSharedPaymentAttempt,
  readSharedPaymentReview, retireVerifiedSharedPayment, serializePendingPayment, subscribeSharedPayments,
  type SharedPaymentReview, type SharedPaymentState,
} from "@/lib/payment-recovery-store";
import { verifyPendingPayment } from "@/app/(workspace)/payment-verification-actions";

const reasons = {
  validation: "Tutar ve ödeme bilgilerini kontrol edin.",
  balance: "Tutar açık bakiyeyi aşıyor veya cari hesap ödeme kabul etmiyor.",
  document: "Belge açık değil veya bu cariye ait değil.",
  accountingTransition: "Muhasebe geçişi sürüyor.",
  "session-required": "Bu ödeme için açık kasa oturumu gerekiyor.",
  "session-changed": "İşlemin hazırlandığı kasa artık açık değil ve bu işlem kaydedilmedi. Kasa bilgileri yenilenecek; kayıtları kontrol ettikten sonra gerekiyorsa yeni ödeme oluşturun.",
  "legacy-session": "Önceki sürümde hazırlanan ödemenin kasa oturumu doğrulanamadı. İşlem bilgisi korunuyor; yeni ödeme oluşturmadan önce cari ve kasa hareketlerini kontrol edin.",
  idempotency: "İşlem anahtarı başka bir kayıtla eşleşiyor.",
  scope: "Oturum veya cari hesap değişti.",
};

const methodLabels: Record<string, string> = {
  CASH: "Nakit", CARD: "Kart", BANK_TRANSFER: "Banka transferi", DEBIT_CARD: "Banka kartı", CREDIT_CARD: "Kredi kartı",
};

export default function RecoverablePaymentForm({
  scope, action, className, children,
}: {
  scope: TillBoundPaymentScope;
  action: (formData: FormData, scope: PaymentScope) => Promise<PaymentReceipt>;
  className?: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  const storageKey = paymentStorageKey(scope);
  const scopeRef = useRef(scope);
  const inFlight = useRef(false);
  const pendingRef = useRef<PendingPayment | null>(null);
  const conflictRef = useRef(0);
  const revision = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [conflictCount, setConflictCount] = useState(0);
  const [pending, setPending] = useState<PendingPayment | null>(null);
  const [conflicts, setConflicts] = useState<PendingPayment[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");

  const applyState = useCallback((state: SharedPaymentState) => {
    pendingRef.current = state.pending;
    conflictRef.current = state.conflictCount;
    setPending(state.pending);
    setConflictCount(state.conflictCount);
    if (state.conflictCount === 0) setConflicts([]);
  }, []);

  const applyReview = useCallback((review: SharedPaymentReview) => {
    applyState(review.state);
    setConflicts(review.conflicts);
  }, [applyState]);

  // The page supplies a scope-based React key so changing actor/target remounts this form.
  // Events are notification hints only; every submission checks the transaction again.
  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      if (inFlight.current) return;
      const current = ++revision.current;
      try {
        const review = await readSharedPaymentReview(scopeRef.current);
        if (cancelled || inFlight.current || revision.current !== current) return;
        applyReview(review);
        setReady(true);
        setBlocked(false);
      } catch {
        if (!cancelled && !inFlight.current && revision.current === current) setBlocked(true);
      }
    }
    void refresh();
    const unsubscribe = subscribeSharedPayments(() => { void refresh(); });
    return () => { cancelled = true; unsubscribe(); };
  }, [storageKey, applyReview]);

  async function send(payment: PendingPayment) {
    const prepared = await beginSharedPaymentAttempt(scopeRef.current, payment);
    applyState(prepared.state);
    if (prepared.attempt === null) {
      setMessage("Bekleyen işlem başka sekmede değişti veya kesinleşti. Güncel işlemi kontrol edin.");
      router.refresh();
      return;
    }
    // The exact command and attempt were durably checked before network I/O.
    // Another reservation prevents releasing a nonterminal initial rejection.
    let result: PaymentReceipt;
    try {
      result = await action(paymentFormData(payment), payment.scope);
      if (!paymentReceiptMatches(result, payment)) throw new Error("UNCONFIRMED_PAYMENT");
    } catch {
      setMessage("İşlem sonucu doğrulanamadı. Yeni bir ödeme yapmadan bu işlemi aynı bilgilerle yeniden doğrulayın.");
      return;
    }
    const finished = await finishSharedPaymentAttempt(scopeRef.current, payment, prepared.attempt, result);
    applyState(finished.state);
    if (result.status === "confirmed") {
      formRef.current?.reset();
      setConfirmed(true);
      router.refresh();
    } else {
      setMessage(reasons[result.reason]);
      if (finished.released && (result.reason === "session-changed" || result.reason === "session-required")) router.refresh();
    }
  }

  async function perform(work: () => Promise<void>, conflictReview = false) {
    if (!ready || blocked || inFlight.current || (conflictReview ? !conflictRef.current : !!conflictRef.current)) return;
    inFlight.current = true;
    revision.current++;
    setConfirmed(false);
    setBusy(true);
    setMessage("");
    setNotice("");
    try {
      await work();
      // A different tab may have advanced the shared state after our own
      // transaction completed. Never enable from an old in-memory snapshot.
      applyReview(await readSharedPaymentReview(scopeRef.current));
    } catch {
      setBlocked(true);
      setMessage("Ortak ödeme kaydı güvenle doğrulanamadı. Yeni ödeme göndermeden önce kayıtları kontrol edin.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function reviewConflict(payment: PendingPayment) {
    // Only the dedicated read-only verifier is used here; we never call the
    // financial action for commands that have ever been conflicted.
    void perform(async () => {
      const verification = await verifyPendingPayment(payment);
      const result = await retireVerifiedSharedPayment(scopeRef.current, payment, verification);
      applyState(result.state);
      if (result.released) {
        setNotice("Sunucuda aynı ödeme kaydı doğrulandı. Yalnızca doğrulanmış bekleyen kayıt kaldırıldı.");
        router.refresh();
      } else if (verification.status === "not-found") {
        setMessage("Sunucuda eşleşen kayıt bulunamadı. Bu, ödemenin oluşmadığını kanıtlamaz; bekleyen kayıt korunuyor.");
      } else if (verification.status === "mismatch") {
        setMessage("İşlem anahtarı farklı bir kayıtla eşleşiyor. Bekleyen kayıt korunuyor.");
      } else if (verification.status === "unresolved") {
        setMessage("Kayıt güvenle doğrulanamadı. Bekleyen kayıt korunuyor.");
      } else {
        setMessage("Kayıt başka bir sekmede değişti veya önceki bir işlemle çakışıyor. Güncel kayıtları kontrol edin.");
      }
    }, true);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || blocked || inFlight.current || pendingRef.current || conflictRef.current) return;
    setConfirmed(false);
    let payment: PendingPayment | null;
    try {
      payment = paymentFromFields(new FormData(event.currentTarget), scope, crypto.randomUUID());
    } catch {
      setBlocked(true);
      return;
    }
    if (!payment) {
      setMessage(reasons.validation);
      return;
    }
    if (scope.cashSessionId === null && paymentNeedsTill(payment.scope.operation, payment.method)) {
      setMessage(reasons["session-required"]);
      router.refresh();
      return;
    }
    const command = payment;
    void perform(async () => {
      const claim = await claimSharedPayment(scopeRef.current, command);
      applyState(claim.state);
      if (!claim.claimed) {
        setMessage("Bu hesapta başka sekmeden bekleyen ödeme var. Yeni ödeme gönderilmedi.");
        return;
      }
      await send(command);
    });
  }

  return (
    <>
      {confirmed && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
        {scope.operation === "CUSTOMER_PAYMENT" ? "Tahsilat kaydedildi." : "Tedarikçi ödemesi kaydedildi."}
      </p>}
      {blocked && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
        Ortak bekleyen ödeme bilgisi güvenle okunamadı veya saklanamadı. Yeni ödeme göndermeyin; kayıtları kontrol edip sayfayı yeniden açın.
      </p>}
      {conflictCount > 0 && <section aria-label="Çakışan ödeme kayıtları" className="space-y-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
        <div role="alert" className="space-y-1">
          <h3 className="font-semibold">Çakışan ödeme kayıtları ({conflictCount})</h3>
          <p>Yeni ödeme ve tekrar gönderim durduruldu. Her kaydı sunucudaki kesinleşmiş ödeme ile karşılaştırabilirsiniz. Bu kontrol tahsilat veya ödeme oluşturmaz.</p>
          <p>Eşleşmeyen veya henüz bulunamayan kayıtlar güvenlik için korunur; cari ve kasa hareketlerini inceleyin.</p>
        </div>
        {conflicts.length > 0 ? <div className="space-y-2">
          {conflicts.map((payment, index) => (
            <article key={serializePendingPayment(payment)} aria-label={`Bekleyen ödeme ${index + 1}`} className="min-w-0 space-y-2 rounded-md border border-amber-300 bg-white/70 p-3">
              <p className="font-semibold">{payment.amount} ₺ · {methodLabels[payment.method] ?? payment.method}</p>
              <dl className="grid min-w-0 gap-1 text-xs sm:grid-cols-[6rem_minmax(0,1fr)]">
                <dt className="font-medium">İşlem anahtarı</dt>
                <dd className="break-all">{payment.idempotencyKey}</dd>
                <dt className="font-medium">Özgün kasa</dt>
                <dd className="break-all">{payment.version === 1 ? "Bilinmiyor (eski sürüm)" : payment.scope.cashSessionId ?? "Açık kasa yoktu"}</dd>
                {payment.documentId && <><dt className="font-medium">Belge</dt><dd className="break-all">{payment.documentId}</dd></>}
                {payment.note && <><dt className="font-medium">Açıklama</dt><dd className="break-words">{payment.note}</dd></>}
              </dl>
              <button type="button" disabled={busy || blocked || !ready} onClick={() => reviewConflict(payment)} className="rounded-md border border-amber-700 px-3 py-2 font-semibold disabled:opacity-50">
                Sunucuda kaydı doğrula
              </button>
            </article>
          ))}
        </div> : <p role="status">Bekleyen kayıtlar okunuyor…</p>}
        {busy && <p role="status">Kayıt doğrulanıyor…</p>}
      </section>}
      {pending && <section role="status" className="space-y-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
        <p className="font-semibold">Sonucu doğrulanmamış ödeme</p>
        <p>{pending.amount} ₺ · {pending.method}{pending.documentId && ` · Belge: ${pending.documentId}`}</p>
        {pending.note && <p>Açıklama: {pending.note}</p>}
        <p>Bu işlem saklandı. Sonuç kesinleşene kadar yeni bir ödeme oluşturmayın.</p>
        {pending.version === 1 && paymentNeedsTill(pending.scope.operation, pending.method) &&
          <p>Önceki sürümün işlem kaydı: yalnızca kesinleşmiş ödeme doğrulanabilir. Eski kasa bilinmediğinde işlem tekrar yazılmaz.</p>}
        <button type="button" disabled={busy || blocked || conflictCount > 0} onClick={() => void perform(() => send(pending))} className="rounded-lg border border-amber-700 px-3 py-2 font-semibold disabled:opacity-50">
          {busy ? "İşlem doğrulanıyor…" : "Aynı işlemi yeniden doğrula"}
        </button>
      </section>}
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {message && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{message}</p>}
      {children && <form ref={formRef} onSubmit={submit}>
        <fieldset className={className} disabled={!ready || blocked || busy || !!pending || conflictCount > 0}>
          {children}
        </fieldset>
      </form>}
    </>
  );
}
