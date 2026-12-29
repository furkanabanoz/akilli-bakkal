"use server";

import { requireCommercialWrite } from "@/lib/saas/tenant-access";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { applyPartyPosition, openPartyPosition, reversePartyPosition, settlePartyPosition } from "@/lib/accounting/party-positions";

const errors: Record<string, string> = {
  POSITION_AMOUNT: "Tutarı kontrol edin.",
  POSITION_ACCOUNT: "Gerekli hesaplar etkin değil veya hesap türü uyuşmuyor.",
  POSITION_FORBIDDEN: "Bu işlem için yetkiniz yok.",
  POSITION_STATUS: "Muhasebe durumu bu işleme izin vermiyor.",
  POSITION_PARTY: "Bu mağazada etkin cari bulunamadı.",
  POSITION_REFERENCE: "Belge referansı ve bakiye türü uyuşmuyor.",
  POSITION_REPLAY: "Aynı işlem anahtarı farklı bilgilerle kullanıldı.",
  POSITION_REVIEW_BALANCE: "İncelenen negatif bakiye bu tutarı karşılamıyor.",
  POSITION_NOT_FOUND: "Bu mağazada işlem bulunamadı.",
  POSITION_DOCUMENT: "Bu cariye ait muhasebeleştirilmiş, açık satış veya alış belgesi bulunamadı.",
  POSITION_DOCUMENT_REVIEW: "Belgeye bağlanmamış ödeme var; açık belge bakiyesi otomatik doğrulanamadı.",
  POSITION_AVAILABLE: "Tutar açık pozisyonu, belge bakiyesini veya cari borcu aşıyor.",
  POSITION_HAS_APPLICATIONS: "Açılışı terslemeden önce mahsupları tersleyin.",
  POSITION_SETTLE_EXISTING: "Fazla kısmı kaydetmeden önce mevcut borcu normal tahsilat veya ödeme yoluyla kapatın.",
  ACCOUNTING_PERIOD_CLOSED: "İşlem tarihi kapalı dönemde.",
  CASH_SESSION_REQUIRED: "Önce kasa oturumu açın.",
};

type State = { message?: string; error?: boolean };

export async function submitPosition(_: State, form: FormData): Promise<State> {
  const user = await requireRole(["OWNER", "MANAGER"]);
  await requireCommercialWrite(user.storeId, "ACCOUNTING");
  const actor = { storeId: user.storeId, userId: user.id };
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const requestKey = text("requestKey");
  const operation = text("operation");
  const id = (name: string) => {
    const value = text(name);
    if (!/^[\w-]{1,128}$/.test(value)) throw new Error("POSITION_NOT_FOUND");
    return value;
  };
  try {
    if (!/^[\w-]{1,128}$/.test(requestKey)) throw new Error("POSITION_REFERENCE");
    await prisma.$transaction(async tx => {
      if (operation === "reverse") return reversePartyPosition(tx, actor, { eventId: id("eventId"), requestKey });
      const raw = text("amount").replace(",", ".");
      if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(raw)) throw new Error("POSITION_AMOUNT");
      const amount = new Prisma.Decimal(raw);
      if (operation === "apply") return applyPartyPosition(tx, actor, { positionId: id("positionId"), documentId: id("documentId"), amount, requestKey });
      if (operation === "settle") {
        const channel = text("channel");
        if (channel !== "CASH" && channel !== "BANK") throw new Error("POSITION_REFERENCE");
        return settlePartyPosition(tx, actor, { positionId: id("positionId"), amount, requestKey, channel });
      }
      const origin = text("origin");
      const kind = text("kind");
      const side = text("side");
      if (operation !== "open" || (side !== "CUSTOMER" && side !== "SUPPLIER") ||
        (origin !== "CASH" && origin !== "BANK" && origin !== "OPENING" && origin !== "REVIEW") ||
        (kind !== "ORDER_ADVANCE" && kind !== "EXCESS" && kind !== "RETURN")) throw new Error("POSITION_REFERENCE");
      const partyId = id("partyId");
      return openPartyPosition(tx, actor, {
        customerId: side === "CUSTOMER" ? partyId : null, supplierId: side === "SUPPLIER" ? partyId : null,
        amount, origin, kind, reference: text("reference"), requestKey,
      });
    });
  } catch (error) {
    const message = error instanceof Error ? errors[error.message] : undefined;
    return { error: true, message: message ?? "İşlem kaydedilmedi. Girdileri ve muhasebe durumunu kontrol edin." };
  }
  revalidatePath("/accounting");
  revalidatePath("/customers");
  revalidatePath("/suppliers");
  return { message: "Cari pozisyon işlemi kaydedildi." };
}
