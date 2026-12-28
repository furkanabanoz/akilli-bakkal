const DAY = 86_400_000;
const ISTANBUL_OFFSET = 3 * 3_600_000;

function parseDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "2017-01-01") return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date.getTime() : null;
}

export function statementRange(search: URLSearchParams) {
  const first = parseDate(search.get("from") ?? "");
  const last = parseDate(search.get("to") ?? "");
  if (first === null || last === null || last < first || last - first >= 366 * DAY) return null;
  // Türkiye 2017'den itibaren yıl boyunca UTC+03 kullanır.
  return { start: new Date(first - ISTANBUL_OFFSET), end: new Date(last + DAY - ISTANBUL_OFFSET) };
}

export function statementCsvText(value: string) {
  const safe = /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function statementEntryLabel(type: string, reversed = false) {
  if (reversed) return "Tahsilat tersleme";
  switch (type) {
    case "OFFSET": return "Mahsup / sınıflandırma";
    case "OPENING": return "Devir farkı";
    case "CREDIT_SALE": return "Veresiye satış";
    case "PAYMENT": return "Tahsilat";
    case "SALE_RETURN": return "Satış iadesi";
    default: return "Diğer hareket";
  }
}
