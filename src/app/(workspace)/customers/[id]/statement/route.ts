import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { statementCsvText as csvText, statementRange, statementEntryLabel } from "@/lib/statement-export";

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
    rows.push([date.format(entry.createdAt), statementEntryLabel(entry.type, Boolean(entry.productCreditReversalOfId)), money(entry.amount), money(balance), entry.note ?? ""]);
  }
  rows.push(["", "Kapanış", "", money(balance), ""]);
  if (search.get("format") === "print" || search.get("format") === "preview") {
    const body = rows.map(row => `<tr>${row.map(value => `<td>${htmlText(value)}</td>`).join("")}</tr>`).join("");
    const html = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Müşteri ekstresi</title>
      <style>*{box-sizing:border-box}body{font:14px system-ui;color:#172c25;background:#f4f7f5;margin:0;padding:clamp(12px,4vw,40px)}main{max-width:1050px;margin:auto;background:white;border:1px solid #dce5df;border-radius:16px;padding:clamp(12px,3vw,32px)}h1{font-size:clamp(22px,4vw,32px);margin:12px 0}.hint{color:#52645b}.summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:24px 0}.metric{border:1px solid #dce5df;border-radius:10px;padding:14px}.metric strong{display:block;font-size:22px;margin-top:8px;font-variant-numeric:tabular-nums}.table-wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:560px}td,th{border-bottom:1px solid #dce5df;padding:12px;text-align:left;overflow-wrap:anywhere}th{background:#edf4ef}td:nth-child(3),td:nth-child(4),th:nth-child(3),th:nth-child(4){text-align:right;font-variant-numeric:tabular-nums}tr{break-inside:avoid}a{color:#146044}@media print{body{background:white;padding:0}main{border:0;padding:0}.hint,.actions{display:none}table{min-width:0}td,th{padding:6px}.table-wrap{overflow:visible}thead{display:table-header-group}}</style>
      <main><div class="actions"><a href="/customers/${encodeURIComponent(id)}#ekstre">← Müşteri hesabına dön</a></div><h1>${htmlText(result.customer.name)} — Hesap ekstresi</h1>
      <p>${htmlText(search.get("from") ?? "")} – ${htmlText(search.get("to") ?? "")} (Türkiye saati)</p>
      <p class="hint">Tarayıcıdaki Yazdır komutuyla yazdırabilir veya PDF olarak kaydedebilirsiniz.</p>
      <div class="summary"><div class="metric">Açılış bakiyesi<strong>${money(result.opening)} TL</strong></div><div class="metric">Net hareket<strong>${money(balance.minus(result.opening))} TL</strong></div><div class="metric">Kapanış bakiyesi<strong>${money(balance)} TL</strong></div><div class="metric">Hareket sayısı<strong>${result.entries.length}</strong></div></div><p>Artı bakiye müşteri borcunu, eksi bakiye müşteri alacağını gösterir.</p><div class="table-wrap" role="region" aria-label="Ekstre hareketleri" tabindex="0"><table><thead><tr>${headings.map(value => `<th scope="col">${value}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div></main></html>`;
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
