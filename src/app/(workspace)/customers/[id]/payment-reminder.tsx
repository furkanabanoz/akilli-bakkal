"use client";

import { useState } from "react";

export default function PaymentReminder({ phone, initialMessage }: { phone: string; initialMessage: string }) {
  const [message, setMessage] = useState(initialMessage);
  const url = `https://wa.me/${phone}?text=${encodeURIComponent(message.trim())}`;
  return <details className="rounded-xl border p-4">
    <summary className="cursor-pointer font-semibold">Ödeme hatırlatması hazırla</summary>
    <label className="mt-3 block text-sm">
      Mesaj
      <textarea className="mt-1 block w-full rounded border p-2" rows={3} maxLength={1000} value={message} onChange={event => setMessage(event.target.value)} />
    </label>
    {message.trim() && <a className="mt-3 inline-block underline" href={url} target="_blank" rel="noopener noreferrer">WhatsApp’ta aç</a>}
    <p className="mt-2 text-sm">Mesaj otomatik gönderilmez. Göndermeden önce alıcıyı ve tutarı kontrol edin.</p>
  </details>;
}
