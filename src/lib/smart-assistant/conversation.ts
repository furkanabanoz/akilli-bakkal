import { parseTurkishMoney, MAX_MONEY } from "./money";
import { monthWindow } from "@/lib/monthly-plan";
import { businessQuestions, parseBusinessQuestion } from "./business-question";

import { DAY_MS as dayMs, istanbulDateKey, istanbulDayBounds, istanbulDayStart, addCalendarDays, istanbulWeekdayIndex, parseCalendarDay } from "./time";

export const assistantPeriods = { today: "Bugün", yesterday: "Dün", "7": "Son 7 gün", "30": "Son 30 gün", month: "Bu ay", "previous-month": "Geçen ay" };

export function assistantPeriodFilter(period: unknown): string {
  return typeof period === "string" && Object.hasOwn(assistantPeriods, period) ? period : "30";
}

export function assistantPeriod(value: string | undefined, now: Date) {
  const day = istanbulDateKey(now);
  const today = istanbulDayStart(day);
  const ago = (days: number) => istanbulDayStart(addCalendarDays(day, -days));
  const month = monthWindow(day.slice(0, 7))!;
  const monday = istanbulWeekdayIndex(day);
  const custom = value ? parseDateRange(value) : null;
  if (custom) {
    const to = new Date(Math.min(+custom.to, +now));
    return { from: new Date(Math.min(+custom.from, +to)), to, label: `${custom.label}${to < custom.to ? " (şu ana kadar)" : ""}` };
  }
  switch (value) {
    case "today": return { from: today, to: now, label: "Bugün (şu ana kadar)" };
    case "yesterday": return { from: ago(1), to: today, label: "Dün" };
    case "week": return { from: ago(monday), to: now, label: "Bu hafta (şu ana kadar)" };
    case "previous-week": return { from: ago(monday + 7), to: ago(monday), label: "Geçen hafta" };
    case "month": return { from: month.start, to: now, label: "Bu ay (şu ana kadar)" };
    case "previous-month": return { from: monthWindow(month.previous)!.start, to: month.start, label: "Geçen ay" };
    case "year": return { from: monthWindow(day.slice(0, 4) + "-01")!.start, to: now, label: "Bu yıl (şu ana kadar)" };
    case "7": return { from: ago(7), to: today, label: "Son 7 tamamlanmış gün" };
    case "90": return { from: ago(90), to: today, label: "Son 90 tamamlanmış gün" };
    default: return { from: ago(30), to: today, label: "Son 30 tamamlanmış gün" };
  }
}

function parseDateRange(value: string) {
  const parts = value.match(/^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/);
  if (!parts) return null;
  const from = parseCalendarDay(parts[1]);
  const until = parseCalendarDay(parts[2]);
  if (!from || !until || +until < +from || +until - +from >= 93 * dayMs) return null;
  return { from: istanbulDayStart(parts[1]), to: istanbulDayBounds(parts[2]).to, label: `${parts[1]} – ${parts[2]}` };
}

export const exampleQuestions = [
  ...businessQuestions,
  "Bugünkü cirom ne kadar?",
  "Bu ay brüt kârım ne kadar?",
  "Hangi ürünlerin stoğu bitiyor?",
  "Bu hafta ne kadar gider yaptım?",
  "Bu ay kartlı satışlarım ne kadar?",
  "20.000 TL bütçeyle hangi ürünleri almalıyım?",
  "Bu ay en çok kâr getiren ürünler hangileri?",
  "Bugün işletmem için ne öneriyorsun?",
  "Bu ay nakit satışlarım ne kadar?",
  "Bu ay veresiye satışlarım ne kadar?",
  "Bu ay brüt kâr marjım ne kadar?",
  "Bu ay işlem sayım kaç?",
  "Bu ay kayıtlı gider sonrası brüt kârım ne kadar?",
];

function normalizeQuestion(question: string) {
  return question.toLocaleLowerCase("tr-TR").normalize("NFD")
    .replace(/\p{M}/gu, "").replaceAll("ı", "i").replace(/\s+/g, " ").trim();
}

function readBudget(input: string) {
  const matches = [...input.matchAll(/(?:^|\s)([^\s]+)\s*(bin\s+)?(?:tl|lira)\b/g)];
  if (matches.length !== 1) return null;

  const [, raw, thousands] = matches[0];
  const prefix = input.slice(0, matches[0].index).trimEnd();

  // Reject separated signs, grouped digits and competing amounts.
  if (/[\d+\-.,−]$/.test(prefix) || /\d/.test(prefix)) {
    return null;
  }

  const suffix = input.slice(matches[0].index + matches[0][0].length);
  if (/\d/.test(suffix)) return null;

  const amount = parseTurkishMoney(raw);
  if (amount === null) return null;

  const total = thousands ? amount.mul(1000) : amount;
  if (total.gt(MAX_MONEY)) return null;

  if (thousands) return total.toString();

  const fraction = raw.match(/,([0-9]{1,2})$/)
    ?? raw.match(/[.]([0-9]{1,2})$/);

  return fraction ? total.toFixed(fraction[1].length) : total.toString();
}

function relativePeriod(input: string) {
  return /gecen ay/.test(input) ? "previous-month"
    : /gecen hafta/.test(input) ? "previous-week"
    : /son 7 gun/.test(input) ? "7"
    : /son 30 gun/.test(input) ? "30"
    : /son (3 ay|90 gun)/.test(input) ? "90"
    : /bu hafta/.test(input) ? "week"
    : /bu ay/.test(input) ? "month"
    : /bu yil/.test(input) ? "year"
    : /\bdun/.test(input) ? "yesterday"
    : /bugun/.test(input) ? "today" : undefined;
}

export function parseQuestion(question: string) {
  if (!question.trim() || question.length > 240) return null;
  const input = normalizeQuestion(question);
  const dates = input.match(/\b(\d{4}-\d{2}-\d{2})\s*(?:ile|\.\.)\s*(\d{4}-\d{2}-\d{2})\b/);
  const range = dates ? dates[1] + ".." + dates[2] : undefined;
  if (range && !parseDateRange(range)) return null;
  const period = range ?? relativePeriod(input);
  if (/butce/.test(input) && /hangi urunleri.*al/.test(input)) {
    const budget = readBudget(input);
    if (budget === null) return null;
    return { intent: "purchase", budget } as const;
  }
  if (parseBusinessQuestion(question) === "purchase-tomorrow") return { intent: "purchase", budget: null, horizon: "tomorrow" } as const;
  if (/hangi urunleri siparis|^(?:once )?siparisleri halledelim/.test(input)) return { intent: "purchase", budget: null } as const;
  if (/en cok.{0,30}kar/.test(input) && /urun/.test(input)) {
    const requested = input.match(/\b(\d{1,2})\s+urun/);
    return { intent: "profit-ranking", period: period ?? "30", count: requested ? Math.max(1, Math.min(15, Number(requested[1]))) : 5 } as const;
  }
  if (/gecen aya gore|en (cok|az)|net kar|zarar|siparis|vade/.test(input)) return null;
  if (period && /^(?:bugun|dun|bu hafta|gecen hafta|bu ay|gecen ay|son (?:7|30|90) gun) (?:nakit|veresiye) satis(?:larim)?(?: ne kadar)?[?!.]?$/.test(input)) return { intent: /nakit/.test(input) ? "cash-sales" as const : "credit-sales" as const, period };
  if (period && /^(?:bugun|dun|bu hafta|gecen hafta|bu ay|gecen ay|son (?:7|30|90) gun) (?:brut kar marjim|islem sayim|kayitli gider sonrasi brut karim)(?: ne kadar| kac)?[?!.]?$/.test(input)) return { intent: /marjim/.test(input) ? "margin" as const : /islem/.test(input) ? "transaction-count" as const : "operating-result" as const, period };
  if (/kartli satis/.test(input) && period) return { intent: "card-sales", period } as const;
  if (/kart/.test(input)) return null;
  if (!period && /tedarikci.*borc/.test(input)) return { intent: "supplier", period } as const;
  if (!period && /kimlerin bana borc|borclu musteri/.test(input)) return { intent: "customer", period } as const;
  if (!period && /kasamda ne kadar/.test(input)) return { intent: "cash", period } as const;
  if (/st[oa][kg]/.test(input) && /bit|kritik|azal/.test(input)) return { intent: "stock", period } as const;
  if (/gider|masraf/.test(input) && period) return { intent: "expense", period } as const;
  if (/brut kar/.test(input) && period) return { intent: "profit", period } as const;
  if (/ciro|satis yaptim|satis tutari|satislarim/.test(input) && period) return { intent: "sales", period } as const;
  if (/ne oneriyorsun|bugun ne yapalim/.test(input)) return { intent: "recommendations", period } as const;
  return null;
}

type DateIntent = "sales" | "profit" | "expense" | "card-sales" | "cash-sales" | "credit-sales" | "margin" | "transaction-count" | "operating-result";
type PurchaseContext = { intent: "purchase"; budget: string | null; count: number; adjustment?: number; horizon?: "tomorrow" };
export type AssistantContext = PurchaseContext | { intent: DateIntent };

export function resolveAssistantQuestion(question: string, context: unknown) {
  const parsed = parseQuestion(question);
  if (parsed?.intent === "purchase") return { ...parsed, count: 8, group: false, draft: false, adjustment: 0 };
  if (parsed || question.length > 240 || !context || typeof context !== "object") return parsed;
  const previous = context as Partial<PurchaseContext> | { intent?: DateIntent };
  const input = normalizeQuestion(question);
  if (previous.intent === "sales" || previous.intent === "profit" || previous.intent === "expense" || previous.intent === "card-sales" || previous.intent === "cash-sales" || previous.intent === "credit-sales" || previous.intent === "margin" || previous.intent === "transaction-count" || previous.intent === "operating-result") {
    if (!/^(?:peki\s+)?(?:dun|bugun|bu hafta|gecen hafta|bu ay|gecen ay|son (?:7|30|90) gun|son 3 ay)[?!.]?$/.test(input)) return null;
    const period = relativePeriod(input);
    return period ? { intent: previous.intent, period } : null;
  }
  if (previous.intent !== "purchase" || !Number.isInteger(previous.count)
      || (previous.count ?? 0) < 1 || (previous.count ?? 0) > 8
      || (previous.adjustment !== undefined && (!Number.isInteger(previous.adjustment) || Math.abs(previous.adjustment) > 100))
      || (previous.budget !== null && (typeof previous.budget !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(previous.budget) || parseTurkishMoney(previous.budget) === null))) return null;

  const change = input.match(/^(?:butcem(?:iz)?\s+|peki\s+)([\d.,]+\s*(?:bin\s+)?(?:tl|lira))(?:\s+olursa)?[?!.]?$/);
  const count = input.match(/^(?:bunlardan\s+)?en acil\s+(\d{1,2})(?:\s+(?:tanesi|urun))?(?:\s+hangisi)?[?!.]?$/);
  const group = /^tedarikcilere gore (?:ayir|grupla)[?!.]?$/.test(input);
  const draft = /^(?:tamam[, ]+)?taslagi hazirla[?!.]?$/.test(input);
  const scale = /^tum miktarlari yuzde (\d{1,3}) (artir|azalt)[?!.]?$/.exec(input);
  if (!change && !count && !group && !draft && !scale) return null;
  if (scale && Number(scale[1]) > 100) return null;
  const budget = change ? readBudget(change[1]) : previous.budget;
  if (change && budget === null) return null;
  return { intent: "purchase" as const, budget: budget ?? null, count: count ? Math.max(1, Math.min(8, Number(count[1]))) : previous.count!,
    group: group || draft, draft, adjustment: scale ? Number(scale[1]) * (scale[2] === "azalt" ? -1 : 1) : previous.adjustment ?? 0,
    ...(previous.horizon === "tomorrow" ? { horizon: "tomorrow" as const } : {}) };
}
