import type { Metadata } from "next";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";
import { paidBillingEnabled } from "@/lib/saas/commercial-mode";
import RegisterForm from "./register-form";

export const metadata: Metadata = { title: "İşletme hesabı oluştur", robots: { index: false, follow: true } };
export const dynamic = "force-dynamic";

export default function RegisterPage() {
  return <RegisterForm availabilityError={accountEmailAvailabilityError()} free={!paidBillingEnabled()} />;
}
