"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { askAssistant } from "./actions";

type Answer = Awaited<ReturnType<typeof askAssistant>>;

export default function QuestionPanel({ examples }: { examples: readonly string[] }) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<{ question: string; answer: Answer }[]>([]);
  const [pending, startTransition] = useTransition();
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <h2 className="font-semibold">İşletmene sor</h2>
    <div className="flex flex-wrap gap-2">
      {examples.map(example => <button key={example} type="button" className="rounded-full border px-3 py-1 text-sm hover:bg-muted" onClick={() => setQuestion(example)}>{example}</button>)}
    </div>
    <form className="flex flex-wrap gap-2" onSubmit={(event) => {
      event.preventDefault();
      const submitted = question.trim();
      if (pending || !submitted) return;
      startTransition(async () => {
        let answer;
        try {
          answer = await askAssistant(submitted);
        } catch {
          answer = "Soru şu anda yanıtlanamadı. Bağlantınızı kontrol edip yeniden deneyin.";
        }
        setMessages(previous => [...previous.slice(-9), { question: submitted, answer }]);
      });
    }}>
      <label className="sr-only" htmlFor="assistant-question">Sorunuz</label>
      <input id="assistant-question" className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2" required maxLength={240} value={question} onChange={(event) => setQuestion(event.target.value)} />
      <button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-60" disabled={pending}>{pending ? "Hesaplanıyor…" : "Sor"}</button>
    </form>
    <div aria-live="polite" className="space-y-2 break-words text-sm">
      {messages.map((message, index) => <div key={index} className="rounded-lg bg-muted p-3">
        <p className="font-medium">{message.question}</p>
        {typeof message.answer === "string" ? <p className="mt-1">{message.answer}</p> : <>
          <p className="mt-1">{message.answer.summary}</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left tabular-nums">
              <thead><tr><th scope="col" className="pr-3">Ürün</th><th scope="col" className="pr-3">Net gelir</th><th scope="col">Brüt kâr</th></tr></thead>
              <tbody>{message.answer.products.map(product => <tr key={product.id} className="border-t">
                <th scope="row" className="py-1 pr-3 font-medium"><Link href={`/products/${encodeURIComponent(product.id)}`} className="underline">{product.name}</Link></th>
                <td className="pr-3">{product.revenue}</td><td>{product.profit}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
      </div>)}
    </div>
  </section>;
}
