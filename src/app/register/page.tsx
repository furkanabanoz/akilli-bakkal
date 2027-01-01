import type { Metadata } from "next";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";
import { paidBillingEnabled } from "@/lib/saas/commercial-mode";
import { supportEmail, supportHref } from "@/lib/saas/customer-presentation";
import RegisterForm from "./register-form";

export const metadata: Metadata = { title: "İşletme hesabı oluştur", robots: { index: false, follow: true } };
export const dynamic = "force-dynamic";

export default function RegisterPage() {
  const email = supportEmail(process.env.SAAS_SUPPORT_EMAIL);
  return <RegisterForm availabilityError={accountEmailAvailabilityError()} free={!paidBillingEnabled()} inviteContact={supportHref(email, "Akıllı Bakkal yeni işletme daveti")} verificationContact={supportHref(email, "Akıllı Bakkal yarım kalan kayıt doğrulaması")} />;
}
