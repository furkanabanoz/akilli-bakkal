import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { statementCsvText, statementRange } from "@/lib/statement-export";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const { id } = await params;
  const range = statementRange(new URL(request.url).searchParams);
  if (!range) return new Response("En fazla 366 günlük geçerli bir tarih aralığı seçin.", { status: 400, headers });
  const { start, end } = range;
  const scope = { storeId: user.storeId, supplierId: id };
  const result = await prisma.$transaction(async tx => {
    const supplier = await tx.supplier.findFirst({
      where: { id, storeId: user.storeId }, select: { name: true, balance: true },
    });
    if (!supplier) return null;
    const later = await tx.supplierLedgerEntry.aggregate({
      where: { ...scope, createdAt: { gte: start } }, _sum: { amount: true },
    });
    const entries = await tx.supplierLedgerEntry.findMany({
      where: { ...scope, createdAt: { gte: start, lt: end } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { createdAt: true, type: true, amount: true, note: true },
      take: 10001,
    });
    return { supplier, opening: supplier.balance.minus(later._sum.amount ?? 0), entries };
  }, { isolationLevel: "RepeatableRead" });

  if (!result) return new Response("Tedarikçi bulunamadı.", { status: 404, headers });
  if (result.entries.length > 10_000) return new Response("Daha kısa bir tarih aralığı seçin.", { status: 400, headers });
  const formatDate = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "medium",
  });
  const money = (amount: typeof result.opening) => amount.toFixed(2).replace(".", ",");
  let balance = result.opening;
  const rows = [
    `Tedarikçi;${statementCsvText(result.supplier.name)}`,
    "Tarih;İşlem;Borç değişimi (TL);Bakiye (TL);Açıklama",
    `;Açılış;;${money(balance)};`,
  ];
  for (const entry of result.entries) {
    balance = balance.plus(entry.amount);
    rows.push([
      statementCsvText(formatDate.format(entry.createdAt)), entry.type === "OFFSET" ? "Mahsup / sınıflandırma" : entry.type === "OPENING" ? "Devir farkı" : entry.type === "PURCHASE_RETURN" ? "Alış iadesi" : entry.type === "PURCHASE" ? "Alış" : "Ödeme",
      money(entry.amount), money(balance), statementCsvText(entry.note ?? ""),
    ].join(";"));
  }
  rows.push(`;Kapanış;;${money(balance)};`);
  return new Response(`\uFEFF${rows.join("\r\n")}`, { headers: {
    ...headers, "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="tedarikci-ekstresi.csv"',
  } });
}
