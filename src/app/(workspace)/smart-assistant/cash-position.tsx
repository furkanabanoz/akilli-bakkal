import Decimal from "decimal.js";

type Horizon = { days: number; committed: Decimal | null; conservative: Decimal | null; stress: Decimal | null };
type Props = { available: Decimal | null; reserve: Decimal | null; horizons: Horizon[] };

export default function CashPosition({ available, reserve, horizons }: Props) {
  if (available === null) return <p className="text-sm text-muted-foreground">Nakit konumu çizilemedi: kasa veya banka tabanı yok.</p>;
  const amounts = [available, ...(reserve === null ? [] : [reserve]), ...horizons.flatMap(row =>
    [row.committed, row.conservative, row.stress].filter((value): value is Decimal => value !== null))];
  const minimum = Decimal.min(0, ...amounts);
  const maximum = Decimal.max(0, ...amounts);
  if (minimum.eq(maximum)) return <p className="text-sm text-muted-foreground">Hesaplanabilen tutarlar 0,00 TL. Eksik senaryolar sıfır kabul edilmez.</p>;
  const extent = maximum.minus(minimum);
  const position = (value: Decimal) => value.minus(minimum).div(extent).mul(100).toNumber();
  const format = (value: Decimal) => value.toFixed(2).replace(".", ",") + " TL";
  const rows = [
    { label: "Başlangıç · kasa ve banka", amounts: [{ value: available, type: "balance", label: "Başlangıç" }] },
    ...horizons.map(row => ({ label: `${row.days} gün`, amounts: [
      { value: row.committed, type: "documented", label: "Belgeli ödemeler sonrası" },
      { value: row.conservative, type: "scenario", label: "Tahsilatlı gider sonrası" },
      { value: row.stress, type: "stress", label: "Tahsilatsız gider sonrası" },
    ] })),
  ];
  return <figure className="rounded-lg border bg-background/60 p-4 text-sm">
    <figcaption className="font-semibold">Nakit konumu · TL</figcaption>
    <p className="mb-4 mt-1 text-xs text-muted-foreground">Dolu nokta: başlangıç · çizgi: belgeli ödemeler sonrası · kesik çizgi: tahsilatlı gider sonrası · kırmızı: tahsilatsız gider sonrası{reserve === null ? "" : ` · rezerv: ${format(reserve)}`}</p>
    <div className="space-y-3">
      {rows.map(row => <div key={row.label} className="grid gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <p className="text-xs font-medium">{row.label}</p>
        <div className="min-w-0">
          <div className="relative mx-2 h-5 border-b border-border" aria-hidden="true">
            <span className="absolute inset-y-0 border-l border-muted-foreground/30" style={{ left: `${position(new Decimal(0))}%` }} />
            {reserve !== null && <span className="absolute inset-y-0 border-l border-dotted border-muted-foreground" style={{ left: `${position(reserve)}%` }} />}
            {row.amounts.map(({ value, type, label }) => value !== null && <span key={type}
              title={`${label}: ${format(value)}`}
              className={`absolute -translate-x-1/2 ${type === "balance" ? "top-1 size-2.5 rounded-full bg-primary" : type === "documented" ? "top-0 h-3 border-l-2 border-primary" : type === "stress" ? "top-0 h-5 border-l-2 border-destructive" : "top-2 h-3 border-l-2 border-dashed border-foreground"}`}
              style={{ left: `${position(value)}%` }} />)}
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums">
            {row.amounts.map(({ label, value }) => <span key={label}>{label}: {value === null ? "Hesaplanamadı" : format(value)}{value !== null && reserve !== null && value.lt(reserve) ? " · rezerv altında" : ""}</span>)}
          </p>
        </div>
      </div>)}
    </div>
  </figure>;
}
