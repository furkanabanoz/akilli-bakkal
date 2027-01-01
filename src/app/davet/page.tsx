import type { Metadata } from "next";
import InviteForm from "./invite-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "İşletme davetini etkinleştir", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function InvitationPage() {
  return <InviteForm />;
}
