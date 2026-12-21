import { monthWindow } from "@/lib/monthly-plan";

const dayMs = 86_400_000;
const istanbul = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" });
export const assistantPeriods = { today: "Bugün", yesterday: "Dün", "7": "Son 7 gün", "30": "Son 30 gün", month: "Bu ay", "previous-month": "Geçen ay" };

export function assistantPeriodFilter(period: unknown): string {
  return typeof period === "string" && Object.hasOwn(assistantPeriods, period) ? period : "30";
}

export function assistantPeriod(value: string | undefined, now: Date) {
  const day = istanbul.format(now);
  const today = new Date(day + "T00:00:00+03:00");
  const ago = (days: number) => new Date(+today - days * dayMs);
  const month = monthWindow(day.slice(0, 7))!;
  const monday = today.getUTCDay();
  switch (value) {
    case "today": return { from: today, to: now, label: "Bugün (şu ana kadar)" };
    case "yesterday": return { from: ago(1), to: today, label: "Dün" };
    case "week": return { from: ago(monday), to: now, label: "Bu hafta (şu ana kadar)" };
    case "previous-week": return { from: ago(monday + 7), to: ago(monday), label: "Geçen hafta" };
    case "month": return { from: month.start, to: now, label: "Bu ay (şu ana kadar)" };
    case "previous-month": return { from: monthWindow(month.previous)!.start, to: month.start, label: "Geçen ay" };
    case "year": return { from: monthWindow(day.slice(0, 4) + "-01")!.start, to: now, label: "Bu yıl (şu ana kadar)" };
    case "7": return { from: ago(7), to: today, label: "Son 7 tamamlanmış gün" };
    default: return { from: ago(30), to: today, label: "Son 30 tamamlanmış gün" };
  }
}

export const exampleQuestions = [
  "Bugünkü cirom ne kadar?",
  "Bu ay brüt kârım ne kadar?",
  "Hangi ürünlerin stoğu bitiyor?",
  "Bu hafta ne kadar gider yaptım?",
  "Bu ay kartlı satışlarım ne kadar?",
  "20.000 TL bütçeyle hangi ürünleri almalıyım?",
  "Bu ay en çok kâr getiren ürünler hangileri?",
  "Bugün işletmem için ne öneriyorsun?",
];

export function parseQuestion(question: string) {
  if (!question.trim() || question.length > 240) return null;
  const input = question.toLocaleLowerCase("tr-TR").normalize("NFD")
    .replace(/\p{M}/gu, "").replaceAll("ı", "i").replace(/\s+/g, " ");
  const period = /gecen ay/.test(input) ? "previous-month"
    : /gecen hafta/.test(input) ? "previous-week"
    : /son 7 gun/.test(input) ? "7"
    : /son 30 gun/.test(input) ? "30"
    : /bu hafta/.test(input) ? "week"
    : /bu ay/.test(input) ? "month"
    : /bu yil/.test(input) ? "year"
    : /\bdun/.test(input) ? "yesterday"
    : /bugun/.test(input) ? "today" : undefined;
  if (/butce/.test(input) && /hangi urunleri.*al/.test(input)) {
    const budget = input.match(/(?:^|\s)(\d{1,10}|\d{1,3}(?:\.\d{3}){1,3})(,\d{1,2})?\s*tl\b/);
    if (!budget || budget[1].replaceAll(".", "").length > 10) return null;
    return { intent: "purchase", budget: budget[1].replaceAll(".", "") + (budget[2]?.replace(",", ".") ?? "") } as const;
  }
  if (/hangi urunleri siparis/.test(input)) return { intent: "purchase", budget: null } as const;
  if (/en cok.{0,30}kar/.test(input) && /urun/.test(input)) {
    const requested = input.match(/\b(\d{1,2})\s+urun/);
    return { intent: "profit-ranking", period: period ?? "30", count: requested ? Math.max(1, Math.min(15, Number(requested[1]))) : 5 } as const;
  }
  if (/gecen aya gore|en (cok|az)|net kar|zarar|siparis|vade/.test(input)) return null;
  if (/kartli satis/.test(input) && period) return { intent: "card-sales", period } as const;
  if (/kart/.test(input)) return null;
  if (!period && /tedarikci.*borc/.test(input)) return { intent: "supplier", period } as const;
  if (!period && /kimlerin bana borc|borclu musteri/.test(input)) return { intent: "customer", period } as const;
  if (!period && /kasamda ne kadar/.test(input)) return { intent: "cash", period } as const;
  if (/st[oa][kg]/.test(input) && /bit|kritik|azal/.test(input)) return { intent: "stock", period } as const;
  if (/gider|masraf/.test(input) && period) return { intent: "expense", period } as const;
  if (/brut kar/.test(input) && period) return { intent: "profit", period } as const;
  if (/ciro|satis yaptim|satis tutari/.test(input) && period) return { intent: "sales", period } as const;
  if (/ne oneriyorsun/.test(input)) return { intent: "recommendations", period } as const;
  return null;
}
