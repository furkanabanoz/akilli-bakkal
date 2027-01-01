import type { Metadata } from "next";
import { accountEmailAvailabilityError } from "@/lib/account-email-readiness";
import ResendForm from "./resend-form";

export const metadata: Metadata = { title: "Doğrulama bağlantısını yeniden iste", robots: { index: false, follow: true } };
export const dynamic = "force-dynamic";

export default function ResendPage() {
  return <ResendForm availabilityError={accountEmailAvailabilityError()} />;
}
