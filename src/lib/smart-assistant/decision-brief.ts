import Decimal from "decimal.js";
import { formatTL } from "./money";
import type { Recommendation } from "./recommendations";

export type BriefDecision = {
  id: string;
  title: string;
  detail: string;
  href: string;
  kind: "Kayıtlı risk" | "Eksik veri" | "Senaryo" | "Plan";
  rank: number;
};

type BriefInput = {
  available: string | null;
  outgoing: string;
  expense: string | null;
  reserve: string | null;
  payablesIncomplete: boolean;
  rules: readonly Recommendation[];
  visibleIds: readonly string[];
  proactive?: { count: number; checked: number; evaluated: number; leadDays: number };
  purchase?: { count: number; net: string | null; guardRequired: boolean; blocked: boolean; invalid: boolean };
};

function finite(value: string | null, signed = false): Decimal | null {
  if (value === null || !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  const result = new Decimal(value);
  return result.isFinite() && (signed || result.gte(0)) ? result : null;
}

const finance = "/smart-assistant?liquidity=review#finance";
const inventory = "/smart-assistant#inventory";
const persistentRisks = new Set(["stock:empty", "cash:count-difference", "supplier:overdue", "purchase:late"]);
export const noUrgentDecision = "Açık öncelikli karar görünmüyor; ertelenen görevler olabilir.";
export const decisionScope = "Bu değerlendirme kayıtlı kasa/banka bileşenleriyle ve işletme kayıtlarıyla sınırlıdır; eksik bileşenler olabilir. Yeni satış, henüz gerçekleşmemiş tahsilat ve banka teyidi içermez.";

export function buildDecisionBrief(input: BriefInput): BriefDecision[] {
  const rows: BriefDecision[] = [];
  const available = finite(input.available, true);
  const outgoing = finite(input.outgoing);
  const expense = finite(input.expense);
  const reserve = finite(input.reserve);
  const missing: string[] = [];
  if (available === null) missing.push("kasa/banka tabanı");
  if (outgoing === null || input.payablesIncomplete) missing.push("tedarikçi vadeleri");
  if (expense === null) missing.push("sabit gider kapsamı");
  if (input.reserve !== null && reserve === null) missing.push("rezerv tutarı");

  if (available !== null && outgoing !== null) {
    const required = outgoing.plus(expense ?? 0).plus(reserve ?? 0);
    const gap = required.minus(available);
    if (gap.gt(0)) rows.push({
      id: "brief:liquidity-gap", rank: 100, kind: "Senaryo", title: "Nakit açığı riskini kontrol edin",
      detail: `7 günlük kayıtlı ödeme${expense !== null ? " ve öngörülen sabit gider" : ""}${reserve !== null ? " ile belirlenen rezerv" : ""} karşısında, yeni satış veya tahsilat olmadan ${formatTL(gap)} fark oluşuyor. ${decisionScope}${missing.length ? " Eksik kapsam nedeniyle tutar tam ihtiyaç değildir." : ""}`,
      href: finance,
    });
    else if (outgoing.gt(0)) rows.push({
      id: "brief:payment-plan", rank: 35, kind: "Plan", title: "Bu haftanın belgeli ödemelerini planlayın",
      detail: `${formatTL(outgoing)} kayıtlı ödeme var. Bu, ödeme gücünün doğrulandığı anlamına gelmez; diğer çıkışları ve gerçek bakiyeyi kontrol edin.`,
      href: finance,
    });
  }
  if (missing.length) rows.push({
    id: "brief:missing-data", rank: 70, kind: "Eksik veri", title: "Finansal kayıt kapsamını tamamlayın",
    detail: `Eksik veya doğrulanamayan: ${missing.join(", ")}. Eksik değerler sıfır varsayılıp güvenli bakiye ilan edilmez.`, href: finance,
  });

  const visible = new Set(input.visibleIds);
  for (const item of input.rules) {
    const critical = item.priority >= 4 || persistentRisks.has(item.id);
    const hidden = !visible.has(item.id);
    if (hidden && !critical) continue;
    if (item.id === "supplier:upcoming" && rows.some(row => row.id === "brief:liquidity-gap" || row.id === "brief:payment-plan")) continue;
    rows.push({
      id: item.id, title: item.label, href: item.destination,
      kind: item.id === "profit:unknown-cost" || item.id === "supplier:reconcile" ? "Eksik veri" : "Kayıtlı risk",
      rank: critical ? 80 + item.priority : 40 + 5 * item.priority,
      detail: `${item.reason}${item.impact ? ` · ${item.impact}` : ""}${hidden ? " Görev listesinde gizli; kayıt sinyali hâlâ sürüyor." : ""}`,
    });
  }
  const proactive = input.proactive;
  if (proactive && Number.isSafeInteger(proactive.count) && proactive.count > 0
      && Number.isSafeInteger(proactive.checked) && Number.isSafeInteger(proactive.evaluated)
      && proactive.checked >= proactive.count && proactive.evaluated >= proactive.checked
      && Number.isInteger(proactive.leadDays) && proactive.leadDays >= 1 && proactive.leadDays <= 30) {
    rows.push({
      id: "brief:proactive-stock", rank: 75, kind: "Senaryo",
      title: "Tedarik süresinden önce tükenebilecek ürünleri inceleyin",
      detail: `${proactive.leadDays} gün içinde ${proactive.count} ürün için tahmini stok açığı var (${proactive.checked}/${proactive.evaluated} aday doğrulanabildi). Tahmin, kayıtlı teslimatların gerçekleşeceğini ve günlük hızın süreceğini varsayar; sipariş onayı değildir.`,
      href: "/smart-assistant?riskWatch=review#early-stock-risk",
    });
  }
  const purchase = input.purchase;
  if (purchase?.invalid || purchase?.blocked) rows.push({
    id: "brief:purchase-blocked", rank: 65, kind: "Eksik veri", title: "Sipariş sınırlarını doğrulayın",
    detail: "Bütçe veya nakit koruması doğrulanamadı. Sınırlar düzeltilmeden dengeli plan güvenli kabul edilmez.", href: inventory,
  });
  else if (purchase && purchase.count > 0 && finite(purchase.net) !== null) rows.push({
    id: "brief:purchase-plan", rank: 25, kind: "Plan", title: "Dengeli sipariş planını inceleyin",
    detail: `${purchase.count} ürün · ${formatTL(finite(purchase.net))} KDV hariç. ${purchase.guardRequired ? "Hesaplanan koruma sınırına uyar; gerçek bakiye ve fiyatı teyit edin." : "Nakit koruması uygulanmadı; ödeme gücü doğrulanmadı."} Otomatik sipariş verilmez.`,
    href: inventory,
  });
  return rows.sort((a, b) => b.rank - a.rank || a.id.localeCompare(b.id));
}
