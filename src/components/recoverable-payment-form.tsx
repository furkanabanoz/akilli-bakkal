"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  canReleasePendingPayment, paymentFormData, paymentFromFields, paymentReceiptMatches,
  paymentStorageKey, validPendingPayment, paymentNeedsTill,
  type PaymentReceipt, type PaymentScope, type PendingPayment, type TillBoundPaymentScope,
} from "@/lib/payment-recovery";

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
  const formRef = useRef<HTMLFormElement>(null);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [pending, setPending] = useState<PendingPayment | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");

  // The page supplies a scope-based React key so changing actor/target remounts this form.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const raw = sessionStorage.getItem(storageKey);
        if (raw !== null) {
          const saved: unknown = JSON.parse(raw);
          if (!validPendingPayment(saved, scopeRef.current)) throw new Error("INVALID_PENDING");
          pendingRef.current = saved;
          setPending(saved);
        }
        setReady(true);
      } catch {
        setBlocked(true);
      }
    });
    return () => { cancelled = true; };
  }, [storageKey]);

  function removeConfirmed(payment: PendingPayment) {
    // Don't erase different state if storage was changed while the request was in flight.
    const expected = JSON.stringify(payment);
    const raw = sessionStorage.getItem(storageKey);
    if (raw !== expected) throw new Error("PAYMENT_STORAGE_CHANGED");
    sessionStorage.removeItem(storageKey);
    if (sessionStorage.getItem(storageKey) !== null) throw new Error("PAYMENT_STORAGE_REMOVE_FAILED");
    pendingRef.current = null;
    setPending(null);
  }

  async function send(payment: PendingPayment, initial: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setConfirmed(false);
    setBusy(true);
    setMessage("");
    try {
      const result = await action(paymentFormData(payment), payment.scope);
      if (!paymentReceiptMatches(result, payment)) throw new Error("UNCONFIRMED_PAYMENT");
      if (result.status === "confirmed") {
        removeConfirmed(payment);
        formRef.current?.reset();
        setConfirmed(true);
        router.refresh();
      } else {
        // A server-confirmed rejection of the first, uninterrupted request is safe
        // to correct. A rejection during recovery does not disprove an earlier
        // request with uncertain outcome; retain that command.
        if (canReleasePendingPayment(result, initial)) {
          removeConfirmed(payment);
          if (result.reason === "session-changed" || result.reason === "session-required") router.refresh();
        }
        setMessage(reasons[result.reason]);
      }
    } catch {
      setMessage("İşlem sonucu doğrulanamadı. Yeni bir ödeme yapmadan bu işlemi aynı bilgilerle yeniden doğrulayın.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || blocked || inFlight.current || pendingRef.current) return;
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
    try {
      // No request may leave until its exact replay payload has been persisted.
      if (sessionStorage.getItem(storageKey) !== null) throw new Error("PAYMENT_ALREADY_PENDING");
      const raw = JSON.stringify(payment);
      sessionStorage.setItem(storageKey, raw);
      if (sessionStorage.getItem(storageKey) !== raw) throw new Error("PAYMENT_NOT_PERSISTED");
    } catch {
      setBlocked(true);
      return;
    }
    pendingRef.current = payment;
    setPending(payment);
    void send(payment, true);
  }

  return (
    <>
      {confirmed && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
        {scope.operation === "CUSTOMER_PAYMENT" ? "Tahsilat kaydedildi." : "Tedarikçi ödemesi kaydedildi."}
      </p>}
      {blocked && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
        Bekleyen ödeme bilgisi güvenle okunamadı veya saklanamadı. Bu sayfadan yeni ödeme göndermeyin; aynı sekmede yeniden açıp kayıtları kontrol edin.
      </p>}
      {pending && <section role="status" className="space-y-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
        <p className="font-semibold">Sonucu doğrulanmamış ödeme</p>
        <p>{pending.amount} ₺ · {pending.method}{pending.documentId && ` · Belge: ${pending.documentId}`}</p>
        {pending.note && <p>Açıklama: {pending.note}</p>}
        <p>Bu işlem saklandı. Sonuç kesinleşene kadar yeni bir ödeme oluşturmayın.</p>
        {pending.version === 1 && paymentNeedsTill(pending.scope.operation, pending.method) &&
          <p>Önceki sürümün işlem kaydı: yalnızca kesinleşmiş ödeme doğrulanabilir. Eski kasa bilinmediğinde işlem tekrar yazılmaz.</p>}
        <button type="button" disabled={busy || blocked} onClick={() => void send(pending, false)} className="rounded-lg border border-amber-700 px-3 py-2 font-semibold disabled:opacity-50">
          {busy ? "İşlem doğrulanıyor…" : "Aynı işlemi yeniden doğrula"}
        </button>
      </section>}
      {message && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{message}</p>}
      {children && <form ref={formRef} onSubmit={submit}>
        <fieldset className={className} disabled={!ready || blocked || busy || !!pending}>
          {children}
        </fieldset>
      </form>}
    </>
  );
}
