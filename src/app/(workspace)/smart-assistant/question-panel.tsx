"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { askAssistant } from "./actions";
import { resolveAssistantQuestion, type AssistantContext } from "@/lib/smart-assistant/conversation";

type Answer = Awaited<ReturnType<typeof askAssistant>>;

export default function QuestionPanel({ examples, proactive }: { examples: readonly string[]; proactive?: string }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<{ question: string; answer: Answer }[]>([]);
  const [pending, startTransition] = useTransition();
  const [context, setContext] = useState<AssistantContext>();
  const [failed, setFailed] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const submitted = question.trim();
    if (pending || !submitted) return;
    setFailed("");
    startTransition(async () => {
      try {
        const answer = await askAssistant(submitted, context);
        const resolved = resolveAssistantQuestion(submitted, context);
        const intent = resolved?.intent;
        if (intent === "purchase") setContext({ intent, budget: resolved.budget, count: resolved.count, adjustment: resolved.adjustment });
        else if (intent === "sales" || intent === "profit" || intent === "expense" || intent === "card-sales") setContext({ intent });
        else setContext(undefined);
        setMessages(previous => [...previous.slice(-9), { question: submitted, answer }]);
        setQuestion("");
      } catch {
        setFailed("Soru şu anda yanıtlanamadı. Bağlantınızı kontrol edip yeniden deneyin.");
      }
    });
  }
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <header className="flex items-center justify-between gap-2">
      <h2 className="font-semibold">İşletmene sor</h2>
      <button type="button" className="rounded-lg border px-3 py-1.5 text-sm disabled:opacity-50" disabled={pending || !messages.length}
        onClick={() => { setMessages([]); setContext(undefined); setQuestion(""); setFailed(""); setCopyStatus(""); }}>Yeni sohbet</button>
    </header>
    {!messages.length && proactive && <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
      <p className="grow">{proactive}</p>
      <button type="button" className="rounded border px-2 py-1 font-medium" onClick={() => setQuestion("Bugün ne yapalım?")}>Bugünkü aksiyonları sor</button>
    </div>}
    <div className="flex flex-wrap gap-2">
      {(context?.intent === "purchase" ? ["Bunlardan en acil 5 tanesi hangisi?", "Tedarikçilere göre ayır", "Peki 10.000 TL olursa?", "Taslağı hazırla"]
        : context ? [...examples, "Peki dün?"] : examples)
        .map(example => <button key={example} type="button" disabled={pending} className="rounded-full border px-3 py-1 text-sm hover:bg-muted" onClick={() => setQuestion(example)}>{example}</button>)}
    </div>
    <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
      <label className="sr-only" htmlFor="assistant-question">Sorunuz</label>
      <textarea id="assistant-question" rows={1} className="min-w-0 flex-1 resize-none rounded-lg border bg-background px-3 py-2 [field-sizing:content] max-h-32" required maxLength={240} value={question} disabled={pending} onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }} />
      <button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-60" disabled={pending}>{pending ? "Hesaplanıyor…" : "Sor"}</button>
    </form>
    {failed && <p role="alert" className="text-sm text-destructive">{failed} <button type="button" className="underline" onClick={() => submit()}>Tekrar dene</button></p>}
    {copyStatus && <p role="status" className="text-xs text-muted-foreground">{copyStatus}</p>}
    <div role="log" aria-label="Sohbet mesajları" className="space-y-3 break-words text-sm">
      {messages.map((message, index) => <div key={index} className="space-y-2">
        <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-muted px-3 py-2 font-medium">{message.question}</p>
        <div className="rounded-xl border px-3 py-2">
        {typeof message.answer === "string" ? <p className="mt-1">{message.answer}</p> : <>
          <p className="mt-1">{message.answer.summary}</p>
          {"products" in message.answer && message.answer.products && <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left tabular-nums">
              <thead><tr><th scope="col" className="pr-3">Ürün</th><th scope="col" className="pr-3">Net gelir</th><th scope="col">Brüt kâr</th></tr></thead>
              <tbody>{message.answer.products.map(product => <tr key={product.id} className="border-t">
                <th scope="row" className="py-1 pr-3 font-medium"><Link href={`/products/${encodeURIComponent(product.id)}`} className="underline">{product.name}</Link></th>
                <td className="pr-3">{product.revenue}</td><td>{product.profit}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          {"purchases" in message.answer && message.answer.purchases && <>
            <ul className="mt-2 space-y-1">
              {message.answer.purchases.map(line => <li key={line.id}><Link href={`/products/${encodeURIComponent(line.id)}`} className="underline">{line.name}</Link> · {line.quantity} temel birim · {line.total} · {line.supplier}</li>)}
            </ul>
            <ul className="mt-2 space-y-1">{message.answer.groups.map(group => <li key={group.id}>{group.name} · {group.count} kalem · {group.total}
              {group.draftLink && <> · <Link className="underline" href={group.draftLink}>Taslak önizlemesini aç</Link></>}
            </li>)}</ul>
            <Link href={message.answer.link} className="mt-2 inline-block underline">Satın alma planına git</Link>
          </>}
        </>}
        <button type="button" className="mt-2 text-xs text-muted-foreground underline" onClick={async event => {
          const response = event.currentTarget.parentElement?.innerText.replace(/\s*Kopyala\s*$/, "");
          try {
            if (!response) return;
            await navigator.clipboard.writeText(response);
            setCopyStatus("Yanıt kopyalandı.");
          } catch {
            setCopyStatus("Tarayıcı panoya yazmaya izin vermedi.");
          }
        }}>Kopyala</button>
        </div>
      </div>)}
    </div>
  </section>;
}
