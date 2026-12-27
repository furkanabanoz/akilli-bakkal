import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { statementCsvText as csvText, statementRange } from "@/lib/statement-export";

const headers = { "Cache-Control": "private, no-store" };

function htmlText(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const { id } = await params;
  const search = new URL(request.url).searchParams;
  const range = statementRange(search);
  if (!range) {
    return new Response("2017 veya sonrasından, en fazla 366 günlük geçerli bir tarih aralığı seçin.", { status: 400, headers });
  }
  const { start, end } = range;
  const scope = { storeId: user.storeId, customerId: id };
  const result = await prisma.$transaction(async tx => {
    const customer = await tx.customer.findFirst({ where: { id, storeId: user.storeId }, select: { name: true, balance: true } });
    if (!customer) return null;
    const totals = await tx.customerLedgerEntry.aggregate({ where: { ...scope, createdAt: { gte: start } }, _sum: { amount: true } });
    const entries = await tx.customerLedgerEntry.findMany({
      where: { ...scope, createdAt: { gte: start, lt: end } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { createdAt: true, type: true, amount: true, note: true, productCreditReversalOfId: true },
      take: 10001,
    });
    return { customer, opening: customer.balance.minus(totals._sum.amount ?? 0), entries };
  }, { isolationLevel: "RepeatableRead" });
  if (!result) return new Response("Müşteri bulunamadı.", { status: 404, headers });
  if (result.entries.length > 10000) return new Response("Daha kısa bir tarih aralığı seçin.", { status: 400, headers });
  const date = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "medium" });
  const headings = ["Tarih", "İşlem", "Tutar (TL)", "Bakiye (TL)", "Açıklama"];
  const money = (amount: typeof result.opening) => amount.toFixed(2).replace(".", ",");
  const rows = [["", "Açılış", "", money(result.opening), ""]];
  let balance = result.opening;
  for (const entry of result.entries) {
    balance = balance.plus(entry.amount);
    rows.push([date.format(entry.createdAt), entry.productCreditReversalOfId ? "PAYMENT_REVERSAL" : entry.type, money(entry.amount), money(balance), entry.note ?? ""]);
  }
  rows.push(["", "Kapanış", "", money(balance), ""]);
  if (search.get("format") === "print") {
    const body = rows.map(row => `<tr>${row.map(value => `<td>${htmlText(value)}</td>`).join("")}</tr>`).join("");
    const html = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Müşteri ekstresi</title>
      <style>body{font:14px system-ui;margin:2rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.4rem;text-align:left}tr{break-inside:avoid}@media print{.hint{display:none}}</style>
      <h1>${htmlText(result.customer.name)} — Hesap ekstresi</h1>
      <p>${htmlText(search.get("from") ?? "")} – ${htmlText(search.get("to") ?? "")} (Türkiye saati)</p>
      <p class="hint">Tarayıcıdaki Yazdır komutuyla yazdırabilir veya PDF olarak kaydedebilirsiniz.</p>
      <table><thead><tr>${headings.map(value => `<th scope="col">${value}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></html>`;
    return new Response(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
  }
  const csv = rows.map(row => row.map((value, index) => value && (index === 0 || index === 4) ? csvText(value) : value).join(";"));
  return new Response(`\uFEFF${[`Müşteri;${csvText(result.customer.name)}`, headings.join(";"), ...csv].join("\r\n")}`, { headers: {
    ...headers,
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="musteri-ekstresi.csv"',
  } });
}
