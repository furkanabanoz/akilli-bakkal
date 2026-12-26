import Decimal from "decimal.js";
import { evidenceToken, type Recommendation } from "./recommendations";

function finiteAmount(value: unknown): Decimal | null {
  try {
    const amount = new Decimal(String(value));
    return amount.isFinite() ? amount : null;
  } catch { return null; }
}

type Amount = { toString(): string };
export function operationalRecommendations(data: {
  stock: { lowStock: { quantity: string; product: { id: string } }[] };
  suppliers: { accounts: { supplierId: string; consistent: boolean; reconciliationVerified?: boolean; overdue: Amount }[]; limited: boolean };
  anomaly: { actual: Amount; baseline: Amount; days: number; day?: string; category?: string } | null;
}): Recommendation[] {
  const rows: Recommendation[] = [];
  const empty = data.stock.lowStock.filter(row => finiteAmount(row.quantity)?.lte(0) === true);
  if (empty.length) rows.push({
    id: "stock:empty", evidence: evidenceToken("empty", JSON.stringify(empty.map(row => [row.product.id, finiteAmount(row.quantity)!.toString()]).sort())),
    label: "Stoksuz ürünleri kontrol edin", reason: `${empty.length} ürün incelenen düşük stok kayıtlarında sıfır veya negatif miktarda.`,
    category: "Stok", priority: 4, method: "Kayıtlı miktar; satış kaybı tahmini veya otomatik sipariş değildir.", destination: "/products/analysis",
  });
  const overdue = data.suppliers.accounts.filter(row => (row.consistent || row.reconciliationVerified === true) && finiteAmount(row.overdue)?.gt(0) === true);
  if (overdue.length) {
    const total = overdue.reduce((sum, row) => sum.plus(row.overdue.toString()), new Decimal(0));
    rows.push({ id: "supplier:overdue", evidence: evidenceToken("overdue", JSON.stringify(overdue.map(row => [row.supplierId, row.overdue.toString()]).sort())),
      label: "Gecikmiş tedarikçi ödemelerini inceleyin", reason: `${overdue.length} tam veya kısmen doğrulanmış tedarikçi hesabında gecikmiş borç var.`,
      category: "Finans", priority: 4, method: "Pozitif bakiyeli hesapların tutarlı belge bağlantıları; vadesiz kayıtlar hariç; kısmi hesaplarda güvenli alt sınır.",
      destination: "/suppliers", impact: total.toFixed(2) + " TL incelenen gecikmiş borç" });
  }
  if (data.anomaly) {
    const actual = finiteAmount(data.anomaly.actual);
    const baseline = finiteAmount(data.anomaly.baseline);
    if (actual && baseline && baseline.gt(0) && actual.gt(baseline) && Number.isInteger(data.anomaly.days) && data.anomaly.days >= 14) rows.push({
      id: "expense:spike", evidence: evidenceToken("expense", actual.toString(), baseline.toString(), data.anomaly.days, data.anomaly.day ?? "", data.anomaly.category ?? ""),
      label: "Olağandışı gider artışını inceleyin", reason: data.anomaly.category
        ? `${data.anomaly.day} · ${data.anomaly.category} gideri geçmiş ortanca ve anomali eşiğini geçti.`
        : "Kayıtlı gider geçmiş ortanca ve anomali eşiğini geçti.",
      category: "Finans", priority: 3, method: "Mevcut gider anomali motoru; tek seferlik giderler de tetikleyebilir.",
      destination: "/cash", impact: actual.minus(baseline).toFixed(2) + " TL medyan üzeri kayıtlı gider" });
  }
  return rows;
}
