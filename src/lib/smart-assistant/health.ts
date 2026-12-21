import Decimal from "decimal.js";

type Inputs = {
  activeProducts: number;
  criticalProducts: number;
  netSales: string;
  grossProfit: string | null;
  cash: string | null;
  debtors: number;
  exceededCredit: number;
  comparableSales?: { current: string; previous: string };
  cashClosures?: { total: number; discrepancies: number };
};

const percentage = (value: Decimal) => Decimal.min(100, Decimal.max(0, value)).toNumber();

export function assistantHealth(input: Inputs) {
  const sales = new Decimal(input.netSales);
  const signals = [
    { title: "Stok sağlığı", score: input.activeProducts ? 100 * (1 - input.criticalProducts / input.activeProducts) : null,
      evidence: `${input.criticalProducts} kritik / ${input.activeProducts} aktif ürün; kritik olmayanların yüzdesi` },
    { title: "Kârlılık", score: sales.gt(0) && input.grossProfit !== null
      ? percentage(new Decimal(input.grossProfit).div(sales).mul(500)) : null,
    evidence: "Pozitif net satış ve bilinen maliyet gerekir; %20 brüt marj 100 puan, sıfır veya altı 0 puan" },
    { title: "Nakit akışı", score: null,
      evidence: input.cash === null ? "Açık kasa kaydı yok" : "Kasa bakiyesi tek başına ödeme gücünü ölçmez" },
    { title: "Satış performansı",
      score: input.comparableSales && new Decimal(input.comparableSales.previous).gt(0)
        ? percentage(new Decimal(input.comparableSales.current).div(input.comparableSales.previous).mul(100)) : null,
      evidence: "Bugünkü net satış / dün aynı saate kadarki net satış × 100, en fazla 100; pozitif kıyas tutarı gerekir" },
    { title: "Müşteri alacak riski", score: input.debtors
      ? Math.max(0, 100 * (1 - input.exceededCredit / input.debtors)) : null,
    evidence: `${input.exceededCredit} limit aşımı / ${input.debtors} limitli, pozitif bakiyeli aktif müşteri; limit aşımı olmayanların yüzdesi, vade riski dahil değil` },
    { title: "Tedarikçi ödeme riski", score: null, evidence: "Belge bazında açık ve vadeli tutar doğrulanmadı" },
    { title: "Stokta bağlı sermaye", score: null, evidence: "Sermaye ABC raporu mevcut; sağlıklı tutar için mağaza hedefi tanımlı değil" },
    { title: "Kasa kapanış disiplini", score: input.cashClosures?.total
      ? 100 * (1 - input.cashClosures.discrepancies / input.cashClosures.total) : null,
    evidence: input.cashClosures
      ? `${input.cashClosures.discrepancies} fark içeren kapanış / ${input.cashClosures.total} kapanış; farksız kapanışların yüzdesi`
      : "Kasa kapanış kaydı yok" },
  ];
  const measured = signals.flatMap(signal => signal.score === null ? [] : [signal.score]);
  return {
    signals,
    coverage: measured.length,
    overall: measured.length >= 2 ? Math.round(measured.reduce((sum, score) => sum + score, 0) / measured.length) : null,
  };
}
