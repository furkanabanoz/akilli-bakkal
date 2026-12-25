export type DetailedQuestion = { kind: "clarify" } | { kind: "stock" | "supplier"; name: string } | { kind: "product" | "category"; name: string; period: string };

export function parseDetailedQuestion(question: string): DetailedQuestion | null {
  if (question.length > 240) return null;
  const natural = question.trim().match(/^(.{1,120}?)(?:\s+ürününün|\s+ürünün|\s+ürünü)?\s+(stoğu kaç gün yeter|stoğu ne zaman biter|tedarikçi fiyatları|alış fiyatları)[?!.]?$/iu);
  if (natural && !natural[1].includes('"')) {
    return { kind: /fiyatları$/iu.test(natural[2]) ? "supplier" : "stock", name: natural[1].trim() };
  }
  const analysis = question.trim().match(/^(.{1,120}?)\s+(ürün|kategori)\s+(bugün|dün|bu ay|geçen ay|son 30 gün)\s+(analizi|kârı|cirosu)[?!.]?$/iu);
  if (analysis && !analysis[1].includes('"')) return parseDetailedQuestion(`"${analysis[1]}" ${analysis[2]} ${analysis[3]} ${analysis[4]}`);
  const match = question.trim().match(/^"([^"\r\n]{1,120})"\s+(.+?)\s*[?!.]?$/u);
  if (!match) return /^(?:ürün|kategori)\s+(?:kâr|kar|ciro|stok)/iu.test(question) ? { kind: "clarify" } : null;
  const name = match[1].trim();
  if (!name) return { kind: "clarify" };
  const tail = match[2].toLocaleLowerCase("tr-TR").replace(/[?!.]$/, "").trim();
  if (tail === "stok tahmini") return { kind: "stock", name };
  if (tail === "tedarikçi fiyatları") return { kind: "supplier", name };
  const financial = /^(ürün|kategori) (bugün|dün|bu ay|geçen ay|son 30 gün) (?:analizi|kârı|cirosu)$/.exec(tail);
  if (!financial) return { kind: "clarify" };
  const periods: Record<string, string> = { "bugün": "today", "dün": "yesterday", "bu ay": "month", "geçen ay": "previous-month", "son 30 gün": "30" };
  return { kind: financial[1] === "ürün" ? "product" : "category", name, period: periods[financial[2]] };
}
