"use server";

import { requirePlatformAdminForMutation } from "@/lib/saas/admin-auth";
import { changeOwnerInvitation, createOwnerInvitation, issueExistingOwnerVerification } from "@/lib/saas/owner-invitations";
import { revalidatePath } from "next/cache";

export type InvitationResult = { status: "idle" | "ok" | "error"; message: string; url?: string; email?: string };

function field(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

function failure(error: unknown): InvitationResult {
  const code = (error as { code?: string })?.code;
  const message = error instanceof Error ? error.message : "";
  return { status: "error", message: message === "EMAIL_EXISTS" || code === "P2002"
    ? "Bu e-posta zaten kullanılıyor. Mevcut bir hesabın parolası veya doğrulama durumu davetle değiştirilemez."
    : message === "NOT_PENDING" ? "Bu hesap artık bekleyen bir davet değil."
    : message === "INVITE_REPLAY" ? "Bu işlem zaten işlendi. Bağlantı kaybolduysa yeni davet oluşturun."
    : message === "NOT_UNVERIFIED_OWNER" ? "Bu adres aktif ancak doğrulanmamış bir işletme sahibi hesabına ait değil."
    : message === "VERIFICATION_LINK_LIMIT" ? "Bu hesabın beş geçerli bağlantısı var. Önce önceki bağlantıyı kullanın veya süresinin dolmasını bekleyin."
    : message === "INVALID_INPUT" ? "İşletme adı, ad soyad ve e-posta bilgilerini kontrol edin."
    : "Davet işlemi tamamlanamadı. Oturumunuzu, uygulama adresini ve bağlantınızı kontrol edin." };
}
function refresh() {
  revalidatePath("/platform/invitations");
  revalidatePath("/platform/audit");
  revalidatePath("/platform");
}

export async function issueInvitation(_previous: InvitationResult, form: FormData): Promise<InvitationResult> {
  const actor = await requirePlatformAdminForMutation();
  if (form.get("confirm") !== "yes") return { status: "error", message: "Davet bağlantısını yalnız belirtilen kişinin e-posta kutusuna göndereceğinizi onaylayın." };
  try {
    const link = await createOwnerInvitation(actor, { storeName: field(form, "storeName"), name: field(form, "name"), email: field(form, "email"), requestId: field(form, "requestId") });
    refresh();
    return { status: "ok", message: "Davet hazır. Bu bağlantıyı yalnız aşağıdaki e-posta adresine gönderin.", ...link };
  } catch (error) { return failure(error); }
}

export async function updateInvitation(_previous: InvitationResult, form: FormData): Promise<InvitationResult> {
  const actor = await requirePlatformAdminForMutation();
  const operation = form.get("operation");
  if ((operation !== "reissue" && operation !== "revoke") || form.get("confirm") !== "yes") return { status: "error", message: "Davet değişikliğini onaylayın." };
  try {
    const result = await changeOwnerInvitation(actor, { userId: field(form, "userId"), requestId: field(form, "requestId"), operation });
    refresh();
    return { status: "ok", message: operation === "reissue" ? "Eski bağlantı iptal edildi. Yeni bağlantıyı yalnız belirtilen e-posta adresine gönderin." : "Davet iptal edildi. Hesap etkinleştirilmedi.", ...(result.url ? { url: result.url, email: result.email } : {}) };
  } catch (error) { return failure(error); }
}

export async function issueAssistedVerification(_previous: InvitationResult, form: FormData): Promise<InvitationResult> {
  const actor = await requirePlatformAdminForMutation();
  if (form.get("confirm") !== "yes") return { status: "error", message: "Bağlantıyı yalnız belirtilen e-posta kutusuna göndereceğinizi onaylayın." };
  try {
    const result = await issueExistingOwnerVerification(actor, { email: field(form, "email"), requestId: field(form, "requestId") });
    refresh();
    return { status: "ok", message: "Doğrulama bağlantısı hazır. Hesap sahibi kayıt sırasında seçtiği parolayı kullanmalıdır. Parola veya doğrulama durumu değiştirilmedi.", ...result };
  } catch (error) { return failure(error); }
}
