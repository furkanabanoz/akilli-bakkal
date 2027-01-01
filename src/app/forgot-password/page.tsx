import type { Metadata } from "next";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";
import ForgotPasswordForm from "./forgot-password-form";

export const metadata: Metadata = { title: "Şifremi unuttum", robots: { index: false, follow: true } };
export const dynamic = "force-dynamic";
export default function ForgotPasswordPage() {
  return <ForgotPasswordForm availabilityError={accountEmailAvailabilityError()} />;
}
