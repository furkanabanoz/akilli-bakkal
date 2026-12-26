"use client";

import { useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUp, Copy, MessageSquarePlus, Sparkles } from "lucide-react";
import { askAssistant } from "./actions";
import { resolveAssistantQuestion, type AssistantContext } from "@/lib/smart-assistant/conversation";
import signature from "./signature.module.css";

type Answer = Awaited<ReturnType<typeof askAssistant>>;

export default function QuestionPanel({ examples, proactive, scenario }: { examples: readonly string[]; proactive?: string; scenario: Record<string, string | number> }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<{ question: string; answer: Answer }[]>([]);
  const [pending, startTransition] = useTransition();
  const [context, setContext] = useState<AssistantContext>();
  const [failed, setFailed] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const suggestions = context?.intent === "purchase"
    ? ["Bunlardan en acil 5 tanesi hangisi?", "Tedarikçilere göre ayır", "Peki 10.000 TL olursa?", "Taslağı hazırla"]
    : context ? ["Peki dün?", ...examples] : examples;
  const suggest = (value: string) => {
    setQuestion(value);
    composer.current?.focus({ preventScroll: true });
  };
  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const submitted = question.trim();
    if (pending || !submitted) return;
    setFailed("");
    startTransition(async () => {
      try {
        const answer = await askAssistant(submitted, context, scenario);
        const resolved = resolveAssistantQuestion(submitted, context);
        const intent = resolved?.intent;
        if (intent === "purchase") setContext({ intent, budget: resolved.budget, count: resolved.count,
          adjustment: resolved.adjustment, horizon: "horizon" in resolved ? resolved.horizon : undefined });
        else if (intent === "sales" || intent === "profit" || intent === "expense" || intent === "card-sales" || intent === "cash-sales" || intent === "credit-sales" || intent === "margin" || intent === "transaction-count" || intent === "operating-result") setContext({ intent });
        else setContext(undefined);
        setMessages(previous => [...previous.slice(-9), { question: submitted, answer }]);
        setQuestion("");
      } catch {
        setFailed("Soru şu anda yanıtlanamadı. Bağlantınızı kontrol edip yeniden deneyin.");
      }
    });
  }
  return <section className={`${signature.rail} overflow-hidden`}>
    <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 sm:px-5">
      <h2 className={`${signature.editorial} flex items-center gap-2 text-2xl`}><Sparkles className="size-4 text-primary" aria-hidden="true" /> İşletmene sor</h2>
      <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-sm hover:bg-muted disabled:opacity-50" disabled={pending || !messages.length}
        onClick={() => { setMessages([]); setContext(undefined); setQuestion(""); setFailed(""); setCopyStatus(""); composer.current?.focus(); }}><MessageSquarePlus aria-hidden="true" className="size-4" /> Yeni sohbet</button>
    </header>
    <div role="log" aria-label="Sohbet mesajları" className="mx-auto max-w-3xl space-y-6 px-4 pt-3 text-sm [overflow-wrap:anywhere] sm:px-7">
      {messages.map((message, index) => <div key={index} className="space-y-5 border-b pb-5">
        <p className="ml-auto w-fit max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-muted px-4 py-2.5 font-medium">{message.question}</p>
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5 sm:gap-4">
        <span className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary sm:size-8"><Sparkles className="size-4" aria-hidden="true" /></span>
        <div className="min-w-0 space-y-2 leading-6">
        {typeof message.answer === "string" ? <p className="whitespace-pre-wrap">{message.answer}</p> : <>
          <p>{message.answer.summary}</p>
          {"kind" in message.answer && message.answer.kind && <>
            <p className="text-xs font-medium text-muted-foreground">{message.answer.kind}</p>
            {message.answer.items.length > 0 && <ul className="divide-y rounded-xl border">
              {message.answer.items.map((item, index) => <li key={index} className="px-3 py-2">
                <Link href={item.href} className="font-medium underline">{item.label}</Link>
                <p>{item.detail}</p>
              </li>)}
            </ul>}
            <Link href={message.answer.source} className="font-medium underline">Kaynağı incele</Link>
          </>}
          {"products" in message.answer && message.answer.products && <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left tabular-nums">
              <thead className="bg-muted text-xs"><tr><th scope="col" className="px-2 py-2">Ürün</th><th scope="col" className="px-2 py-2 text-right">Net gelir</th><th scope="col" className="px-2 py-2 text-right">Brüt kâr</th></tr></thead>
              <tbody>{message.answer.products.map(product => <tr key={product.id} className="border-t">
                <th scope="row" className="px-2 py-2 font-medium"><Link href={`/products/${encodeURIComponent(product.id)}`} className="underline">{product.name}</Link></th>
                <td className="px-2 text-right">{product.revenue}</td><td className="px-2 text-right">{product.profit}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          {"purchases" in message.answer && message.answer.purchases && <>
            <ul className="divide-y rounded-xl border">
              {message.answer.purchases.map(line => <li key={line.id} className="flex flex-wrap justify-between gap-x-3 px-3 py-2"><div><Link href={`/products/${encodeURIComponent(line.id)}`} className="font-medium underline">{line.name}</Link><p className="text-xs text-muted-foreground">{line.supplier} · {line.quantity} temel birim</p></div><span className="tabular-nums">{line.total}</span></li>)}
            </ul>
            <ul className="space-y-1">{message.answer.groups.map(group => <li key={group.id} className="rounded-xl bg-muted p-2.5">{group.name} · {group.count} kalem · {group.total}
              {group.draftLink && <> · <Link className="font-medium underline" href={group.draftLink}>Taslak önizlemesini aç</Link></>}
            </li>)}</ul>
            <Link href={message.answer.link} className="inline-flex min-h-10 items-center rounded-lg border px-3 font-medium hover:bg-muted">Satın alma planına git</Link>
          </>}
        </>}
        <button type="button" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:bg-muted" onClick={async event => {
          const response = event.currentTarget.parentElement?.innerText.replace(/\s*Kopyala\s*$/, "");
          try {
            if (!response) return;
            await navigator.clipboard.writeText(response);
            setCopyStatus("Yanıt kopyalandı.");
          } catch {
            setCopyStatus("Tarayıcı panoya yazmaya izin vermedi.");
          }
        }}><Copy className="size-3.5" aria-hidden="true" /> Kopyala</button>
        </div>
        </div>
      </div>)}
    </div>
    <div className="mx-auto flex max-w-3xl flex-col gap-2 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-5">
    <div className="order-2 flex flex-wrap gap-1.5">
      {!messages.length && proactive && <button title={proactive} type="button" className="min-h-9 rounded-md px-2 text-xs font-medium text-primary underline underline-offset-4" onClick={() => suggest("Bugün ne yapalım?")}>Bugünkü aksiyonları sor</button>}
      {suggestions.slice(0, 4).map(example => <button key={example} type="button" disabled={pending} className="min-h-10 rounded-xl border px-3 py-1 text-left text-xs font-medium hover:bg-muted" onClick={() => suggest(example)}>{example}</button>)}
      {suggestions.length > 4 && <details className="basis-full">
        <summary className="min-h-9 cursor-pointer content-center text-xs font-medium text-primary">Daha fazla soru</summary>
        <div className="flex flex-wrap gap-1.5 pt-1.5">
          {suggestions.slice(4).map(example => <button key={example} type="button" disabled={pending}
            className="min-h-10 rounded-xl border px-3 py-1 text-left text-xs font-medium hover:bg-muted" onClick={() => suggest(example)}>{example}</button>)}
        </div>
      </details>}
    </div>
    <form className="order-1 flex min-w-0 items-end gap-2 rounded-lg border bg-background p-1.5 focus-within:ring-2 focus-within:ring-primary/40" onSubmit={submit}>
      <label className="sr-only" htmlFor="assistant-question">Sorunuz</label>
      <textarea ref={composer} id="assistant-question" rows={1} placeholder="Bir soru yazın…" className="max-h-32 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-base outline-none [field-sizing:content]" required maxLength={240} value={question} disabled={pending} onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }} />
      <button aria-label="Sor" className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-60" disabled={pending}><ArrowUp className="size-5" aria-hidden="true" /></button>
    </form>
    {failed && <p role="alert" className="order-3 text-sm text-destructive">{failed} <button type="button" className="underline" onClick={() => submit()}>Tekrar dene</button></p>}
    {copyStatus && <p role="status" className="order-3 text-xs text-muted-foreground">{copyStatus}</p>}
    {pending && <p role="status" className="order-3 text-xs text-muted-foreground">Yanıt hazırlanıyor…</p>}
    {!pending && messages.length > 0 && <p className="order-3 hidden text-xs text-muted-foreground sm:block">Enter ile gönder · Shift+Enter ile yeni satır</p>}
    </div>
  </section>;
}
