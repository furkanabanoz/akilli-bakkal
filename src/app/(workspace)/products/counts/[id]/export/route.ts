import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { statementCsvText } from "@/lib/statement-export";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole(["OWNER", "MANAGER"]);
  const { id } = await params;
  const count = await prisma.stockCount.findFirst({
    where: { id, storeId: user.storeId },
    include: { lines: {
      where: { product: { storeId: user.storeId } },
      include: { product: { select: { name: true, unit: true } } },
      orderBy: { product: { name: "asc" } },
    } },
  });
  if (!count) return new Response("Sayım bulunamadı", { status: 404 });
  const rows = [["Sayım", "Durum", "Ürün", "Birim", "Beklenen", "Sayılan", "Fark", "Onaylı hareket kimliği"],
    ...count.lines.map(line => [count.title, count.status, line.productNameSnapshot || `${line.product.name} (güncel ad)`, line.unitSnapshot || "Geçmiş birim bilinmiyor", line.expectedQuantity.toString(), line.countedQuantity?.toString() || "", line.countedQuantity?.minus(line.expectedQuantity).toString() || "", line.movementId || ""])];
  return new Response("\uFEFF" + rows.map(row => row.map(statementCsvText).join(";")).join("\r\n"), { headers: {
    "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="stok-sayimi.csv"', "Cache-Control": "private, no-store",
  } });
}
