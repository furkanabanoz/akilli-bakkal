"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

type Scope = { storeId: string; userId: string; kind: "expense" | "movement"; sessionId: string | null };
type Command = { scope: Scope; key: string; fields: Record<string, string> };
type Receipt = { status: "confirmed" | "rejected" | "unresolved"; key: string; reason?: string };

const fieldNames = {
  expense: ["categoryId", "amount", "method", "note"],
  movement: ["operation", "amount", "note"],
} as const;

const reasons: Record<string, string> = {
  validation: "Girilen bilgileri kontrol edin.",
  category: "Gider kategorisi bulunamadı veya arşivlenmiş.",
  subscription: "Abonelik erişimi gerekiyor. Bekleyen işlem korunuyor; yenilemeden sonra aynı anahtarla doğrulayın.",
  accountingTransition: "Muhasebe geçişi sürüyor.",
  "session-required": "Nakit işlem için açık kasa oturumu gerekiyor.",
  "session-changed": "Önceki kasa oturumu kapalı ve işlem kaydedilmedi. Güncel kasa oturumuyla yeni işlem oluşturabilirsiniz.",
  idempotency: "İşlem anahtarı başka bir kayda ait.",
  scope: "Kullanıcı veya mağaza değişti.",
};

function readPending(raw: string, storeId: string, userId: string, kind: Scope["kind"]): Command {
  const cmd = JSON.parse(raw) as Command;
  if (!cmd || cmd.scope?.kind !== kind || cmd.scope.storeId !== storeId || cmd.scope.userId !== userId ||
      !(cmd.scope.sessionId === null || typeof cmd.scope.sessionId === "string") ||
      typeof cmd.key !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(cmd.key) ||
      !cmd.fields || typeof cmd.fields !== "object" || Object.keys(cmd.fields).length !== fieldNames[kind].length ||
      !fieldNames[kind].every(name => typeof cmd.fields[name] === "string")) {
    throw new Error("INVALID_CASH_COMMAND");
  }
  return cmd;
}

export default function RecoverableCashForm({ scope, action, children }: {
  scope: Scope;
  action: (form: FormData, scope: Scope) => Promise<Receipt>;
  children: ReactNode;
}) {
  const { storeId, userId, kind } = scope;
  // The key survives changing the till. The saved command retains its original till.
  const storageKey = "akilli-bakkal:cash-command:v1:" + JSON.stringify([storeId, userId, kind]);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Command | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw = sessionStorage.getItem(storageKey);
        if (raw !== null) setPending(readPending(raw, storeId, userId, kind));
        setReady(true);
      } catch {
        setMessage("Bekleyen kasa kaydı okunamadı. Mağazanın kasa hareketlerini kontrol edin.");
      }
    });
    return () => { active = false; };
  }, [storageKey, storeId, userId, kind]);

  async function send(command: Command, initial: boolean) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const serialized = JSON.stringify(command);
      if (sessionStorage.getItem(storageKey) !== serialized) throw new Error("COMMAND_CHANGED");
      const data = new FormData();
      for (const name of fieldNames[kind]) data.set(name, command.fields[name]);
      data.set("idempotencyKey", command.key);
      const result = await action(data, command.scope);
      if (result?.key !== command.key || sessionStorage.getItem(storageKey) !== serialized) throw new Error("RECEIPT_MISMATCH");
      // A closed original till cannot accept even a delayed copy of the same command.
      const terminalTillRejection = result.status === "rejected" &&
        (result.reason === "session-changed" || result.reason === "session-required");
      if (result.status === "confirmed" || (result.status === "rejected" && (initial || terminalTillRejection))) {
        sessionStorage.removeItem(storageKey);
        if (sessionStorage.getItem(storageKey) !== null) throw new Error("COMMAND_NOT_REMOVED");
        setPending(null);
      }
      if (result.status === "confirmed") {
        formRef.current?.reset();
        setMessage(kind === "expense" ? "Gider kaydedildi." : "Nakit hareketi kaydedildi.");
        router.refresh();
      } else {
        setMessage(reasons[result.reason ?? ""] ?? "İşlemin sonucunu kasa kayıtlarından kontrol edin.");
        if (terminalTillRejection) router.refresh();
      }
    } catch {
      setMessage("İşlem sonucu doğrulanamadı. Aynı işlem anahtarıyla yeniden doğrulayın.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy || sending.current || pending) return;
    try {
      const form = new FormData(event.currentTarget);
      const fields: Record<string, string> = {};
      for (const name of fieldNames[kind]) {
        const value = form.get(name);
        if (typeof value !== "string") throw new Error("INVALID_FORM");
        fields[name] = value;
      }
      const command = { scope, key: crypto.randomUUID(), fields };
      if (sessionStorage.getItem(storageKey) !== null) throw new Error("PENDING_CASH_COMMAND");
      sessionStorage.setItem(storageKey, JSON.stringify(command));
      setPending(command);
      void send(command, true);
    } catch {
      setReady(false);
      setMessage("İşlem bilgileri saklanamadı. Sayfayı aynı sekmede yenileyip kasa kayıtlarını kontrol edin.");
    }
  }

  return <section className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <form ref={formRef} onSubmit={submit}>
      <fieldset className="min-w-0 space-y-3" disabled={!ready || busy || !!pending}>{children}</fieldset>
    </form>
    {pending && <div className="space-y-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
      <p role="status">Sonucu doğrulanmamış {kind === "expense" ? "gider" : "nakit hareketi"} · {pending.fields.amount} ₺</p>
      {pending.fields.note && <p>{pending.fields.note}</p>}
      <button type="button" disabled={busy || !ready} onClick={() => void send(pending, false)} className="min-h-10 rounded-lg border px-3 font-semibold">
        {busy ? "İşlem doğrulanıyor…" : "Aynı işlemi yeniden doğrula"}
      </button>
    </div>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
