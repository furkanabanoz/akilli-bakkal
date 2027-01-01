import "server-only";
import { getAppUrl } from "@/lib/app-url";

export const accountEmailUnavailableMessage =
  "E-posta doğrulama hizmeti şu anda kullanılamıyor. Yeni hesap oluşturmak veya bağlantı istemek için lütfen daha sonra tekrar deneyin.";

/** Detect missing configuration before creating accounts or rotating tokens.
 * This checks configuration only; it does not guarantee provider delivery.
 */
export function accountEmailAvailabilityError(): string | null {
  const sender = process.env.EMAIL_FROM?.trim();
  const address = sender?.match(/<([^<>]+)>$/)?.[1]?.trim() ?? sender;
  if (!process.env.RESEND_API_KEY?.trim() || !address ||
      !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address) ||
      /@resend\.dev$/i.test(address)) {
    return accountEmailUnavailableMessage;
  }
  try {
    const url = getAppUrl();
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || url.pathname !== "/") return accountEmailUnavailableMessage;
  } catch {
    return accountEmailUnavailableMessage;
  }
  return null;
}
