const questions = [
  ["daily-brief", "Bugün işletmem nasıl gidiyor?", /bugun.*isletme.*(?:nasil|durum)/],
  ["profit-diagnosis", "Neden bu ay daha az kâr ettim?", /neden.*(?:az|dus).*kar|kar.*neden.*(?:az|dus)/],
  ["purchase-tomorrow", "Yarın hangi ürünleri sipariş etmeliyim?", /yarin.*(?:hangi urunleri|ne).*siparis/],
  ["idle-capital", "Hangi ürünlere gereksiz para bağlıyorum?", /gereksiz para|atil sermaye|olu stok/],
  ["cash-risk", "Önümüzdeki ay nakit sıkıntısı yaşar mıyım?", /nakit.*(?:sikinti|acik|riski)/],
  ["collections", "Hangi müşterilerden tahsilat yapmalıyım?", /hangi musteriler.*tahsilat|kimden tahsilat/],
  ["supplier-compare", "Hangi tedarikçiyle çalışmak daha avantajlı?", /hangi tedarikci.*(?:avantaj|uygun|iyi)/],
  ["profit-opportunities", "Kârımı artırmak için ne yapmalıyım?", /kar.*(?:artir|yukselt)/],
  ["early-stock-risk", "Tedarik süresinden önce hangi ürünlerin stoğu tükenebilir?", /tedarik.*once.*(?:stok|tuken)|(?:erken|onceden).*stok.*risk/],
  ["top-actions", "Bugün yapmam gereken en önemli üç işlem nedir?", /(?:en onemli|en acil).*(?:uc|3).*(?:islem|is|gorev|aksiyon)/],
] as const;

export const businessQuestions = questions.map(([, example]) => example);
export type BusinessIntent = (typeof questions)[number][0];

export function parseBusinessQuestion(question: string): BusinessIntent | null {
  if (question.length > 240) return null;
  const normalized = question.toLocaleLowerCase("tr-TR").normalize("NFD")
    .replace(/\p{M}/gu, "").replaceAll("ı", "i").replace(/\s+/g, " ").trim();
  return questions.find(([, , pattern]) => pattern.test(normalized))?.[0] ?? null;
}
